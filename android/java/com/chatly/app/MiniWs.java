package com.chatly.app;

import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Collections;

import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Minimal RFC 6455 WebSocket client over TLS (no external dependencies)
 * used by the background notification service.
 */
final class MiniWs {
  interface Listener {
    void onOpen();
    void onText(String text);
    void onClosed(Throwable reason);
  }

  private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  private static final SecureRandom RANDOM = new SecureRandom();

  private final String host;
  private final int port;
  private final String path;
  private final String cookie;
  private final Listener listener;
  private final Object writeLock = new Object();

  private volatile boolean closed;
  private volatile Socket raw;
  private SSLSocket ssl;
  private InputStream in;
  private OutputStream out;

  MiniWs(String host, int port, String path, String cookie, Listener listener) {
    this.host = host;
    this.port = port;
    this.path = path;
    this.cookie = cookie;
    this.listener = listener;
  }

  void close() {
    closed = true;
    Socket r = raw;
    if (r != null) {
      try {
        r.close();
      } catch (IOException ignored) {
      }
    }
  }

  /** Blocks until the connection ends (or {@link #close()} is called). */
  void run() {
    Throwable reason = null;
    try {
      connect();
      if (listener != null) listener.onOpen();
      readLoop();
    } catch (Throwable t) {
      reason = t;
    } finally {
      closed = true;
      Socket r = raw;
      raw = null;
      if (r != null) {
        try {
          r.close();
        } catch (IOException ignored) {
        }
      }
      if (listener != null) {
        try {
          listener.onClosed(reason);
        } catch (Throwable ignored) {
        }
      }
    }
  }

  private void connect() throws Exception {
    Socket plain = new Socket();
    raw = plain;
    plain.connect(new InetSocketAddress(host, port), 15000);
    plain.setSoTimeout(15000);
    plain.setTcpNoDelay(true);
    SSLSocket s = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault())
        .createSocket(plain, host, port, true);
    SSLParameters params = s.getSSLParameters();
    params.setEndpointIdentificationAlgorithm("HTTPS");
    try {
      params.setServerNames(Collections.singletonList(new SNIHostName(host)));
    } catch (Throwable ignored) {
    }
    s.setSSLParameters(params);
    ssl = s;
    s.startHandshake();
    in = s.getInputStream();
    out = s.getOutputStream();

    byte[] nonce = new byte[16];
    RANDOM.nextBytes(nonce);
    String key = Base64.encodeToString(nonce, Base64.NO_WRAP);
    String req = "GET " + path + " HTTP/1.1\r\n" +
        "Host: " + host + "\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key + "\r\n" +
        "Sec-WebSocket-Version: 13\r\n" +
        "Origin: https://" + host + "\r\n" +
        "User-Agent: ChatlyAndroid/1.6.0\r\n" +
        "Cookie: " + cookie + "\r\n\r\n";
    out.write(req.getBytes(StandardCharsets.UTF_8));
    out.flush();

    ByteArrayOutputStream head = new ByteArrayOutputStream();
    int tail = 0;
    while (true) {
      int b = in.read();
      if (b < 0) throw new EOFException("closed during handshake");
      head.write(b);
      if (head.size() > 32768) throw new IOException("handshake too large");
      tail = (tail << 8) | (b & 0xFF);
      if (tail == 0x0D0A0D0A) break;
    }
    String text = new String(head.toByteArray(), StandardCharsets.ISO_8859_1);
    String[] lines = text.split("\r\n");
    if (lines.length == 0 || !lines[0].contains(" 101")) {
      throw new IOException("handshake rejected: " + (lines.length > 0 ? lines[0] : "?"));
    }
    String accept = null;
    for (String line : lines) {
      int colon = line.indexOf(':');
      if (colon > 0 && line.substring(0, colon).trim().equalsIgnoreCase("sec-websocket-accept")) {
        accept = line.substring(colon + 1).trim();
      }
    }
    String expected = Base64.encodeToString(
        MessageDigest.getInstance("SHA-1").digest((key + GUID).getBytes(StandardCharsets.ISO_8859_1)),
        Base64.NO_WRAP);
    if (accept != null && !accept.equals(expected)) throw new IOException("bad websocket accept");

    s.setSoTimeout(30000);
  }

  private void readLoop() throws Exception {
    long lastActivity = System.currentTimeMillis();
    ByteArrayOutputStream fragmented = null;
    int fragOpcode = 0;
    while (!closed) {
      int b0;
      try {
        b0 = in.read();
      } catch (SocketTimeoutException te) {
        long now = System.currentTimeMillis();
        if (now - lastActivity > 95000L) throw new IOException("websocket idle timeout");
        sendFrame(0x9, new byte[] { 1 });
        continue;
      }
      if (b0 < 0) throw new EOFException("websocket closed by server");
      int b1 = readByte();
      boolean fin = (b0 & 0x80) != 0;
      int op = b0 & 0x0F;
      boolean masked = (b1 & 0x80) != 0;
      long len = b1 & 0x7F;
      if (len == 126) {
        len = ((long) readByte() << 8) | readByte();
      } else if (len == 127) {
        len = 0;
        for (int i = 0; i < 8; i++) len = (len << 8) | readByte();
      }
      if (len < 0 || len > 4_000_000L) throw new IOException("frame too large");
      byte[] mask = masked ? readN(4) : null;
      byte[] payload = readN((int) len);
      if (mask != null) {
        for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      lastActivity = System.currentTimeMillis();
      if (op == 0x8) {
        return;
      } else if (op == 0x9) {
        sendFrame(0xA, payload);
      } else if (op == 0xA) {
        // pong: activity was already refreshed
      } else if (op == 0x1 || op == 0x2 || op == 0x0) {
        if (op != 0x0) {
          fragmented = new ByteArrayOutputStream();
          fragOpcode = op;
        }
        if (fragmented == null) fragmented = new ByteArrayOutputStream();
        fragmented.write(payload);
        if (fragmented.size() > 4_000_000) throw new IOException("message too large");
        if (fin) {
          byte[] all = fragmented.toByteArray();
          fragmented = null;
          int code = fragOpcode;
          fragOpcode = 0;
          if (code == 0x1 && listener != null) listener.onText(new String(all, StandardCharsets.UTF_8));
        }
      }
    }
  }

  private int readByte() throws IOException {
    int b = in.read();
    if (b < 0) throw new EOFException("unexpected end of stream");
    return b;
  }

  private byte[] readN(int n) throws IOException {
    byte[] buf = new byte[n];
    int off = 0;
    while (off < n) {
      int r = in.read(buf, off, n - off);
      if (r < 0) throw new EOFException("unexpected end of stream");
      off += r;
    }
    return buf;
  }

  private void sendFrame(int opcode, byte[] payload) throws IOException {
    synchronized (writeLock) {
      OutputStream o = out;
      if (o == null) throw new IOException("not connected");
      o.write(0x80 | (opcode & 0x0F));
      int len = payload.length;
      if (len < 126) {
        o.write(0x80 | len);
      } else if (len < 65536) {
        o.write(0x80 | 126);
        o.write((len >> 8) & 0xFF);
        o.write(len & 0xFF);
      } else {
        o.write(0x80 | 127);
        for (int i = 7; i >= 0; i--) o.write((int) (((long) len >> (8 * i)) & 0xFF));
      }
      byte[] mask = new byte[4];
      RANDOM.nextBytes(mask);
      o.write(mask);
      byte[] data = new byte[len];
      for (int i = 0; i < len; i++) data[i] = (byte) (payload[i] ^ mask[i & 3]);
      o.write(data);
      o.flush();
    }
  }
}
