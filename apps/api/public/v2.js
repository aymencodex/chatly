
/* ==================== 01_core.js ==================== */
/* Chatly v2 — Liquid Glass Premium (frontend enhancement layer) */
(()=>{
'use strict';
if(window.__v2)return;window.__v2=true;

/* ---------------- originals (captured before overriding) ---------------- */
const O={
  api,look,seal,sealOwn,sealTo,openOwn,decodeText,unseal,setupKeys,deliver,flushOutbox,sendNow,record,attachment,
  transcribeSheet,translateSheet,renderFeature,featureCompose,paintMsg,msgMenu,paintPinBar,notify,draw,refresh,
  chatMenu,render,go,open,close,connect,paintHead,setReply,joinFlow,statusCompose,openViewer,closeFriendsSheet,
  groupInfo,history,applyLite,boot,editMsg,forwardSheet,scheduleSheet,setPref,status,themeSheet,deleteChatSheet,
  newGroup,applyChatTheme,renderStatuses,loadDrafts,saveDraftNow,loadStatuses,friends
};
let _origConnect=O.connect;

/* ---------------- shared state ---------------- */
const V2=window.V2={
  s:null,folders:[],inbox:'all',vault:[],vaultQ:'',vaultKind:'all',vaultFolder:'',
  channels:[],chQ:'',topics:[],topic:'',group:null,gkind:null,chanAdmin:false,ro:false,
  trans:new Map(),pendingId:null,stab:'account',peopleQ:'',vaultLoaded:false,settingsLoaded:false,
  foldersLoaded:false,chanSet:new Set(),_who:null,rec:null,st:null,pollSeq:0
};

/* ---------------- icons (Lucide style, stroke via CSS) ---------------- */
const strokeIcons=['megaphone','shield','shieldCheck','clock','moon','trash','copy','folder','folderPlus','star','bellOff','note','link','check','checkCheck','play','pause','upload','plus','eyeOff','key','device','palette','info','qr','poll','send2','download','ban','flag','at','hash','volume','wifiOff','smartphone','monitor','refresh','sparkles','userPlus','userCheck','logOut','image','film','music','bookmark','tag','filter','menu','chevD','chevS','arrowUp','rotate','replyAll','type','globe','lock2','mail','calendar','gift','zap','layers','sliders','grid','list','mic2','square','circle','dot','share'];
const I2={
  megaphone:'M3 11l18-7v16L3 13zM3 11H2a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h1M7 13v6a2 2 0 0 0 4 0v-4',
  shield:'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  shieldCheck:'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  clock:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2',
  moon:'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  trash:'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6',
  copy:'M9 9h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1M5 15H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v1',
  folder:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  folderPlus:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6',
  star:'M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9z',
  bellOff:'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h16M3 3l18 18M10.3 21a2 2 0 0 0 3.4 0',
  note:'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
  link:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  check:'M20 6L9 17l-5-5',
  checkCheck:'M18 6L7 17l-4-4M22 10l-7.5 7.5L13 16',
  play:'M6 4l14 8-14 8z',
  pause:'M7 4h3v16H7zM14 4h3v16h-3z',
  upload:'M12 16V4M7 9l5-5 5 5M4 20h16',
  plus:'M12 5v14M5 12h14',
  eyeOff:'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c7 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3 7 10 7c1.5 0 2.8-.3 4-.8',
  key:'M21 2l-2 2M15.5 7.5l3 3L21 8l-3-3zM11.5 11.5a5 5 0 1 0-6 6L7 19l2-2 2 2 2-2-2-2 1.5-1.5z',
  device:'M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M8 20h8M12 16v4',
  palette:'M12 22a10 10 0 1 1 10-10c0 3-2 4-4 4h-2a2 2 0 0 0-1.5 3.3A1.7 1.7 0 0 1 12 22zM7.5 10.5h.01M11 7h.01M15.5 9h.01',
  info:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16v-4M12 8h.01',
  qr:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v3M17 20h4M14 20h.01',
  poll:'M6 20V10M12 20V4M18 20v-7',
  send2:'m22 2-7 20-4-9-9-4zM22 2 11 13',
  download:'M12 4v12M7 11l5 5 5-5M4 20h16',
  ban:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M4.9 4.9l14.2 14.2',
  flag:'M5 21V4M5 4h12l-2 4 2 4H5',
  at:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
  hash:'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
  volume:'M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13',
  smartphone:'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2',
  monitor:'M3 4h18v12H3zM8 20h8M12 16v4',
  refresh:'M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M3 21v-5h5M21 3v5h-5',
  sparkles:'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z',
  userPlus:'M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6',
  userCheck:'M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M17 11l2 2 4-4',
  logOut:'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  image:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M21 15l-5-5L5 21',
  film:'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
  music:'M9 18V5l11-2v13M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6M17 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  bookmark:'M6 3h12v18l-6-4-6 4z',
  tag:'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01',
  filter:'M3 5h18l-7 8v6l-4 2v-8z',
  menu:'M4 6h16M4 12h16M4 18h16',
  chevD:'m6 9 6 6 6-6',
  chevS:'m9 6 6 6-6 6',
  arrowUp:'M12 19V5M5 12l7-7 7 7',
  rotate:'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  type:'M4 7V5h16v2M9 19h6M12 5v14',
  globe:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20',
  lock2:'M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1M8 11V7a4 4 0 0 1 8 0v4',
  mail:'M3 5h18v14H3zM3 6l9 7 9-7',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  gift:'M4 12h16v9H4zM3 8h18v4H3zM12 8v13M12 8c-2-4-6-4-6-1.5S9 8 12 8c2-4 6-4 6-1.5S15 8 12 8',
  zap:'M13 2L4 14h7l-1 8 9-12h-7z',
  layers:'M12 3l10 5-10 5L2 8zM2 13l10 5 10-5M2 17l10 5 10-5',
  sliders:'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  square:'M4 4h16v16H4z',
  circle:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20'
};
I2.share='M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13';
for(const k of strokeIcons){ if(!I[k] && I2[k]) I[k]=I2[k]; }

/* ---------------- i18n additions [ar,en,fr] ---------------- */
Object.assign(T,{
  /* tabs & generic */
  tabAccount:['الحساب','Account','Compte'],tabAppearance:['المظهر','Appearance','Apparence'],tabChat:['الدردشة','Chat','Discussion'],
  tabPrivacy:['الخصوصية','Privacy','Confidentialité'],tabFocus:['التركيز','Focus','Concentration'],tabFolders:['المجلدات','Folders','Dossiers'],
  tabSecurity:['الأمان','Security','Sécurité'],tabAbout:['حول','About','À propos'],
  reset:['استعادة الافتراضي','Reset','Réinitialiser'],on:['مفعّل','On','Activé'],off:['معطّل','Off','Désactivé'],
  cloudSaved:['تم الحفظ والمزامنة سحابياً','Saved & synced','Enregistré et synchronisé'],customColor:['لون مخصص','Custom color','Couleur personnalisée'],
  accent2:['اللون الثانوي','Secondary color','Couleur secondaire'],wallpaper:['خلفية التطبيق','App wallpaper','Fond de l’application'],
  chatWallpaper:['خلفية المحادثات','Chat wallpaper','Fond des discussions'],autoWp:['تلقائي','Auto','Auto'],
  density:['كثافة الواجهة','Interface density','Densité de l’interface'],comfortable:['مريحة','Comfortable','Confortable'],compact:['مضغوطة','Compact','Compact'],
  motion:['الحركات والتأثيرات','Motion & animations','Animations et effets'],adaptive:['الأداء التكيفي','Adaptive performance','Performance adaptative'],
  adaptiveHint:['يخفف الزجاج والحركات تلقائياً على الأجهزة الضعيفة','Automatically lightens glass & motion on weaker devices','Allège automatiquement le verre et les animations sur les appareils modestes'],
  dataSaver:['موفر البيانات','Data saver','Économie de données'],wpAurora:['الشفق','Aurora','Aurore'],wpMidnight:['منتصف الليل','Midnight','Minuit'],
  wpOcean:['المحيط','Ocean','Océan'],wpSunset:['الغروب','Sunset','Coucher du soleil'],wpForest:['الغابة','Forest','Forêt'],wpRose:['الورد','Rose','Rose'],wpMesh:['شبكة الألوان','Mesh','Maillage'],wpPlain:['سادة','Plain','Uni'],
  /* delivery & notifications */
  delivery:['وضع تسليم الرسائل','Message delivery mode','Mode de livraison des messages'],
  delReadable:['قراءة متعددة الأجهزة','Multi-device readable','Lisible multi-appareils'],
  delReadableHint:['رسائل مقروءة على كل أجهزتك مع إشعارات واضحة وقابلة للقراءة — مشفّرة أثناء النقل (TLS) ويقرأها الخادم. ليست تشفيراً طرفاً لطرف.','Messages readable on all your devices with clear readable notifications — encrypted in transit (TLS), readable by the server. Not end-to-end encrypted.','Messages lisibles sur tous vos appareils avec notifications claires — chiffrés en transit (TLS), lisibles par le serveur. Pas de chiffrement de bout en bout.'],
  delE2e:['تشفير طرف لطرف','End-to-end encryption','Chiffrement de bout en bout'],
  delE2eHint:['WebCrypto ECDH P-256 + AES-256-GCM على أجهزتك. لا يظهر نص الرسالة في الإشعارات (إشعار عام فقط).','WebCrypto ECDH P-256 + AES-256-GCM on your devices. Notification text is generic (no preview).','WebCrypto ECDH P-256 + AES-256-GCM sur vos appareils. Les notifications sont génériques (sans aperçu).'],
  readableInfo:['وضع القراءة المتعددة','Multi-device readable mode','Mode lisible multi-appareils'],
  readableInfoText:['في هذا الوضع تُرسل الرسائل عبر اتصال TLS مشفّر وتُخزَّن مقروءة للخادم حتى تتمكن كل أجهزتك من قراءتها وعرض الإشعارات. هذا ليس تشفيراً طرفاً لطرف. يمكنك التبديل إلى وضع التشفير طرفاً لطرف من الإعدادات.','In this mode messages travel over encrypted TLS and are stored readable by the server so all your devices can read them and show notification previews. This is not end-to-end encryption. You can switch to E2E in Settings.','Dans ce mode, les messages passent par TLS chiffré et sont stockés lisibles par le serveur afin que tous vos appareils les lisent et affichent les aperçus. Ce n’est pas du chiffrement de bout en bout. Vous pouvez passer au mode E2E dans les Réglages.'],
  e2eInfo:['تشفير طرف لطرف (WebCrypto)','End-to-end encryption (WebCrypto)','Chiffrement de bout en bout (WebCrypto)'],
  e2eInfoText:['رسائلك مشفّرة على جهازك بمفاتيحك (ECDH P-256 + AES-256-GCM) ولا يستطيع الخادم قراءتها. للقراءة على جهاز جديد ستحتاج كلمة مرورك لفتح صندوق المفاتيح.','Your messages are encrypted on your device with your keys (ECDH P-256 + AES-256-GCM); the server cannot read them. On a new device you unlock your keybox with your password.','Vos messages sont chiffrés sur votre appareil avec vos clés (ECDH P-256 + AES-256-GCM) ; le serveur ne peut les lire. Sur un nouvel appareil, déverrouillez le coffre de clés avec votre mot de passe.'],
  preview:['معاينة نص الرسالة في الإشعار','Show message preview in notifications','Afficher l’aperçu du message'],
  previewHint:['عند الإيقاف يظهر «رسالة جديدة» فقط','When off, notifications only say “New message”','Désactivé, la notification indique seulement « Nouveau message »'],
  pushEnable:['تفعيل الإشعارات الفورية','Enable push notifications','Activer les notifications push'],
  pushEnabled:['الإشعارات مفعّلة','Notifications enabled','Notifications activées'],
  volume:['مستوى الصوت','Sound volume','Volume du son'],
  /* privacy */
  privLastSeen:['من يرى آخر ظهور','Who sees last seen','Qui voit la dernière connexion'],privOnline:['إظهار حالة الاتصال','Show online status','Afficher le statut en ligne'],
  privRead:['إشعارات القراءة (✓✓)','Read receipts (✓✓)','Accusés de lecture (✓✓)'],privPhoto:['من يرى صورتي الشخصية','Who sees my profile photo','Qui voit ma photo de profil'],
  privPhone:['البحث عني برقم الهاتف','Let people find me by phone','Me trouver par téléphone'],
  privEveryone:['الجميع','Everyone','Tout le monde'],privFriends:['الأصدقاء','Friends','Amis'],privNobody:['لا أحد','Nobody','Personne'],
  privHint:['تُطبَّق إعدادات الخصوصية على الخادم وتُزامن مع كل أجهزتك.','Privacy settings are enforced by the server and synced to all your devices.','Les réglages de confidentialité sont appliqués par le serveur et synchronisés sur tous vos appareils.'],
  blockedUsers:['المستخدمون المحظورون','Blocked users','Utilisateurs bloqués'],noBlocked:['لا مستخدمين محظورين','No blocked users','Aucun utilisateur bloqué'],
  /* focus */
  focusDnd:['عدم الإزعاج','Do not disturb','Ne pas déranger'],focusDndHint:['كتم كل الإشعارات مؤقتاً','Silence all notifications','Couper toutes les notifications'],
  quietHours:['ساعات الهدوء','Quiet hours','Heures calmes'],quietFrom:['من','From','De'],quietTo:['إلى','To','À'],quietClear:['مسح','Clear','Effacer'],quietOn:['الهدوء مفعّل الآن','Quiet hours active','Heures calmes actives'],
  muteGroups:['كتم إشعارات المجموعات','Mute group notifications','Mettre en sourdine les groupes'],muteChannels:['كتم إشعارات القنوات','Mute channel notifications','Mettre en sourdine les canaux'],
  importantOnly:['الإشعارات المهمة فقط','Important chats only','Discussions importantes uniquement'],
  focusHint:['الرسائل الصامتة والمحادثات المهمة تبقى مسموحة دائماً. المجموعات والقنوات تُصنَّف تلقائياً.','Silent messages and important chats always come through. Groups and channels are classified automatically.','Les messages silencieux et les discussions importantes passent toujours. Groupes et canaux sont classés automatiquement.'],
  importantTag:['مهم','Important','Important'],markImportant:['وسم كمهم','Mark important','Marquer important'],unmarkImportant:['إزالة وسم مهم','Remove important','Retirer important'],
  /* folders & inbox */
  folders:['مجلدات ذكية','Smart folders','Dossiers intelligents'],newFolder:['مجلد جديد','New folder','Nouveau dossier'],folderName:['اسم المجلد','Folder name','Nom du dossier'],
  folderRule:['القاعدة','Rule','Règle'],folderIcon:['الأيقونة','Icon','Icône'],noFolders:['لا مجلدات بعد. أنشئ مجلداً لتنظيم محادثاتك.','No folders yet. Create one to organize your chats.','Aucun dossier. Créez-en un pour organiser vos discussions.'],
  addToFolder:['إضافة إلى مجلد','Add to folder','Ajouter à un dossier'],folderDelete:['حذف المجلد','Delete folder','Supprimer le dossier'],folderSaved:['تم حفظ المجلد','Folder saved','Dossier enregistré'],
  ruleCustom:['محادثات مختارة','Selected chats','Discussions choisies'],ruleUnread:['غير المقروءة','Unread','Non lues'],rulePersonal:['الشخصية','Personal','Personnelles'],ruleGroups:['المجموعات','Groups','Groupes'],ruleChannels:['القنوات','Channels','Canaux'],ruleImportant:['المهمة','Important','Importantes'],ruleArchived:['المؤرشفة','Archived','Archivées'],
  folderConvs:['المحادثات المختارة','Chosen chats','Discussions choisies'],folderHint:['المجلدات الذكية تُصنّف المحادثات تلقائياً حسب القاعدة، ويمكنك دائماً إضافة محادثات يدوياً.','Smart folders classify chats automatically by rule; you can always add chats manually.','Les dossiers intelligents classent automatiquement par règle ; vous pouvez toujours ajouter des discussions manuellement.'],
  manageFolders:['إدارة المجلدات','Manage folders','Gérer les dossiers'],inboxAll:['الكل','All','Tout'],inboxUnread:['غير مقروءة','Unread','Non lues'],inboxPersonal:['شخصية','Personal','Perso'],inboxGroups:['مجموعات','Groups','Groupes'],inboxChannels:['قنوات','Channels','Canaux'],inboxImportant:['مهمة','Important','Importantes'],inboxArchived:['مؤرشفة','Archived','Archivées'],
  noChatsInFolder:['لا محادثات في هذا المجلد','No chats in this folder','Aucune discussion dans ce dossier'],noArchived:['لا محادثات مؤرشفة','No archived chats','Aucune discussion archivée'],
  /* 2fa & security */
  twofa:['التحقق بخطوتين (2FA)','Two-step verification (2FA)','Vérification en deux étapes (2FA)'],twofaOn:['مفعّل','Enabled','Activé'],twofaOff:['غير مفعّل','Not enabled','Désactivé'],
  twofaEnable:['تفعيل التحقق بخطوتين','Enable 2FA','Activer la 2FA'],twofaScan:['امسح رمز QR بتطبيق المصادقة (Google Authenticator، Authy…) ثم أدخل الرمز المكوّن من 6 أرقام.','Scan the QR code with an authenticator app (Google Authenticator, Authy…) then enter the 6-digit code.','Scannez le QR avec une application d’authentification (Google Authenticator, Authy…) puis saisissez le code à 6 chiffres.'],
  twofaSecret:['المفتاح اليدوي','Manual secret key','Clé manuelle'],twofaCode:['رمز التحقق','Verification code','Code de vérification'],twofaDisable:['تعطيل التحقق بخطوتين','Disable 2FA','Désactiver la 2FA'],
  twofaRecovery:['رموز الاستعادة الاحتياطية','Recovery codes','Codes de secours'],twofaRecoveryHint:['احفظ هذه الرموز في مكان آمن. كل رمز يُستعمل مرة واحدة فقط لاستعادة الدخول.','Store these codes somewhere safe. Each code works once to recover your login.','Conservez ces codes en sécurité. Chaque code fonctionne une seule fois.'],
  twofaEnabled:['تم تفعيل التحقق بخطوتين بنجاح','Two-step verification enabled','Vérification en deux étapes activée'],twofaNeed:['أدخل رمزاً صحيحاً','Enter a valid code','Saisissez un code valide'],
  twofaSetupTitle:['إعداد التحقق بخطوتين','Set up two-step verification','Configurer la vérification en deux étapes'],
  twofaConfirm:['تأكيد وتفعيل','Confirm & enable','Confirmer et activer'],twofaTitle:['التحقق بخطوتين','Two-step verification','Vérification en deux étapes'],
  twofaLoginHint:['أدخل رمز تطبيق المصادقة أو أحد رموز الاستعادة.','Enter the code from your authenticator app or a recovery code.','Saisissez le code de votre application ou un code de secours.'],
  twofaBad:['رمز التحقق غير صحيح، حاول مجدداً','Invalid verification code, try again','Code invalide, réessayez'],
  verify:['تحقق','Verify','Vérifier'],downloadCodes:['تنزيل الرموز','Download codes','Télécharger les codes'],savedCodes:['حفظت الرموز','I saved the codes','J’ai enregistré les codes'],
  activeSessions:['الجلسات والأجهزة النشطة','Active sessions & devices','Sessions et appareils actifs'],revoke:['إنهاء الجلسة','Revoke','Révoquer'],revokeOthers:['إنهاء كل الجلسات الأخرى','Revoke all other sessions','Révoquer toutes les autres sessions'],
  currentSession:['هذا الجهاز','This device','Cet appareil'],loginEvents:['سجل عمليات الدخول','Login history','Historique des connexions'],noEvents:['لا عمليات دخول مسجلة','No login events yet','Aucune connexion enregistrée'],
  pinLock:['قفل التطبيق برمز PIN','App PIN lock','Verrouillage par code PIN'],dangerZone:['منطقة الخطر','Danger zone','Zone sensible'],unknownDevice:['جهاز غير معروف','Unknown device','Appareil inconnu'],
  /* vault */
  vault:['الخزنة','Vault','Coffre'],vaultHint:['ملاحظات وروابط وملفات محفوظة خاصة بحسابك — متزامنة على جميع أجهزتك ومخزّنة على الخادم.','Private notes, links and files saved to your account — synced across your devices and stored on the server.','Notes, liens et fichiers privés enregistrés sur votre compte — synchronisés sur vos appareils et stockés sur le serveur.'],
  addNote:['ملاحظة جديدة','New note','Nouvelle note'],addLink:['رابط جديد','New link','Nouveau lien'],uploadFile:['رفع ملف','Upload file','Téléverser'],
  noteTitle:['العنوان','Title','Titre'],noteBody:['النص','Text','Texte'],linkUrl:['الرابط','URL','Lien'],vaultEmpty:['الخزنة فارغة. احفظ ملاحظة أو رابطاً أو ملفاً.','Your vault is empty. Save a note, link or file.','Votre coffre est vide. Enregistrez une note, un lien ou un fichier.'],
  vaultSearch:['ابحث في الخزنة…','Search vault…','Rechercher dans le coffre…'],vaultAll:['الكل','All','Tout'],vNote:['ملاحظة','Note','Note'],vLink:['رابط','Link','Lien'],vImage:['صورة','Image','Image'],vFile:['ملف','File','Fichier'],vVoice:['تسجيل صوتي','Voice','Audio'],
  folder:['المجلد','Folder','Dossier'],folderNone:['بدون مجلد','No folder','Sans dossier'],saveToVault:['حفظ في الخزنة','Save to Vault','Enregistrer dans le coffre'],savedToVault:['تم الحفظ في الخزنة','Saved to Vault','Enregistré dans le coffre'],
  vaultCantVideo:['الفيديو غير مدعوم في الخزنة حالياً','Video is not supported in Vault yet','La vidéo n’est pas encore prise en charge dans le coffre'],vaultPrivate:['الخزنة خاصة بحسابك (وليست مشفّرة طرفاً لطرف)','Vault is private to your account (not end-to-end encrypted)','Le coffre est privé à votre compte (pas chiffré de bout en bout)'],
  editNote:['تعديل','Edit','Modifier'],openOriginal:['فتح الأصل','Open original','Ouvrir l’original'],savedAt:['تاريخ الحفظ','Saved','Enregistré'],
  /* channels */
  channels:['القنوات','Channels','Canaux'],newChannel:['قناة جديدة','New channel','Nouveau canal'],channelName:['اسم القناة','Channel name','Nom du canal'],
  channelHandle:['المعرّف (a-z0-9_)','Handle (a-z0-9_)','Identifiant (a-z0-9_)'],channelDesc:['الوصف','Description','Description'],channelPublic:['قناة عامة','Public channel','Canal public'],
  channelApproval:['قبول المنضمين يدوياً','Approve followers manually','Approuver les abonnés manuellement'],channelMembers:['الأعضاء','Members','Membres'],
  createChannel:['إنشاء القناة','Create channel','Créer le canal'],join:['انضمام','Join','Rejoindre'],joinedBtn:['عضو','Following','Abonné'],requested:['طلب معلّق','Requested','Demande envoyée'],
  followers:['متابع','followers','abonnés'],posts:['منشور','posts','publications'],views:['مشاهدة','views','vues'],noChannels:['لا قنوات ظاهرة بعد. أنشئ أول قناة!','No channels yet. Create the first one!','Aucun canal. Créez le premier !'],
  searchChannels:['ابحث عن قناة…','Search channels…','Rechercher un canal…'],joinRequests:['طلبات الانضمام','Join requests','Demandes d’adhésion'],approve:['قبول','Approve','Approuver'],deny:['رفض','Deny','Refuser'],
  channelReadOnly:['للمشرفين فقط النشر في هذه القناة','Only admins can post in this channel','Seuls les administrateurs publient dans ce canal'],channelSettings:['إعدادات القناة','Channel settings','Paramètres du canal'],
  editChannel:['تعديل القناة','Edit channel','Modifier le canal'],saveChanges:['حفظ التغييرات','Save changes','Enregistrer'],channelInvite:['رابط الدعوة','Invite link','Lien d’invitation'],
  joinRequested:['تم إرسال طلب الانضمام','Join request sent','Demande d’adhésion envoyée'],joinRequest:['طلب انضمام','Join request','Demande d’adhésion'],joinedChannel:['انضممت إلى القناة','Joined the channel','Vous avez rejoint le canal'],
  joinDenied:['تم رفض طلبك','Your request was declined','Votre demande a été refusée'],channelPrivate:['خاصة','Private','Privé'],channelPublicTag:['عامة','Public','Public'],approvalTag:['بقبول المشرف','Approval required','Approbation requise'],channelSub:['تابع القناة','Follow channel','Suivre le canal'],noJoinRequests:['لا طلبات انضمام','No join requests','Aucune demande d’adhésion'],
  /* topics */
  topics:['المواضيع','Topics','Sujets'],topicAll:['الكل','All','Tous'],newTopic:['موضوع جديد','New topic','Nouveau sujet'],topicName:['اسم الموضوع','Topic name','Nom du sujet'],topicPh:['اكتب موضوعاً…','Type a topic…','Écrivez un sujet…'],topicFilter:['تصفية حسب الموضوع','Filter by topic','Filtrer par sujet'],
  /* locked / e2e keybox */
  lockedMsg:['رسالة مشفّرة — اضغط لفك القفل','Encrypted message — tap to unlock','Message chiffré — touchez pour déverrouiller'],unlockKeys:['فتح صندوق المفاتيح','Unlock keybox','Déverrouiller le coffre de clés'],unlockHint:['أدخل كلمة مرور حسابك لفتح صندوق المفاتيح ومزامنة مفاتيح جهازك.','Enter your account password to unlock your keybox and sync this device’s keys.','Saisissez le mot de passe de votre compte pour déverrouiller le coffre de clés.'],
  unlocked:['تم فتح صندوق المفاتيح','Keybox unlocked','Coffre de clés déverrouillé'],
  /* report / translation text */
  report:['إبلاغ','Report','Signaler'],reported:['تم الإبلاغ، شكراً لك','Reported, thank you','Signalé, merci'],reportReason:['سبب الإبلاغ','Report reason','Motif du signalement'],reportNote:['ملاحظة (اختياري)','Note (optional)','Note (facultatif)'],
  rp_spam:['مزعج / رسائل جماعية','Spam','Spam'],rp_abuse:['إساءة أو تنمّر','Abuse','Abus'],rp_fake:['حساب مزيف','Fake account','Faux compte'],rp_scam:['احتيال','Scam','Arnaque'],rp_other:['سبب آخر','Other','Autre'],
  showInChat:['عرض في المحادثة','Show in chat','Afficher dans la discussion'],translatedBy:['الترجمة','Translation','Traduction'],removeTranslation:['إزالة الترجمة','Remove translation','Retirer la traduction'],
  toAr:['العربية','Arabic','Arabe'],speed:['السرعة','Speed','Vitesse'],
  /* voice recorder */
  recSend:['إرسال التسجيل','Send recording','Envoyer l’enregistrement'],recCancel:['إلغاء التسجيل','Cancel recording','Annuler l’enregistrement'],recPause:['إيقاف مؤقت','Pause','Pause'],recResume:['متابعة','Resume','Reprendre'],
  recTooShort:['التسجيل قصير جداً','Recording is too short','Enregistrement trop court'],voicePreview:['معاينة الرسالة الصوتية','Voice message preview','Aperçu du message vocal'],recording:['جارٍ التسجيل…','Recording…','Enregistrement…'],
  /* moments additions */
  statusSelected:['أشخاص محددون','Selected people','Personnes choisies'],statusSelectedPick:['اختر من يرى حالتك','Choose who can see it','Choisissez qui peut la voir'],statusDuration:['مدة العرض','Duration','Durée'],statusSec:['ثانية','s','s'],
  statusVideo:['فيديو','Video','Vidéo'],statusPhoto:['صورة','Photo','Photo'],statusAddVideo:['إضافة فيديو','Add video','Ajouter une vidéo'],statusRemoveMedia:['إزالة الوسائط','Remove media','Retirer le média'],
  statusVideoTooBig:['الفيديو أكبر من 25 ميغابايت','Video exceeds 25 MB','Vidéo supérieure à 25 Mo'],statusMediaHint:['صور أو فيديو حتى 25MB — تظهر في عارض ملء الشاشة','Photo or video up to 25MB — shown in a full-screen viewer','Photo ou vidéo jusqu’à 25 Mo — affichée en plein écran'],
  /* people */
  people:['الأشخاص','People','Personnes'],findPeople:['ابحث عن أشخاص','Find people','Trouver des personnes'],searchPeople:['ابحث باسم المستخدم أو @المعرّف أو الهاتف…','Search username, @handle or phone…','Rechercher un pseudo, @identifiant ou téléphone…'],
  addById:['إضافة عبر Chatly ID','Add by Chatly ID','Ajouter via Chatly ID'],incomingReq:['طلبات واردة','Incoming requests','Demandes reçues'],outgoingReq:['طلبات مرسلة','Sent requests','Demandes envoyées'],
  chatlyId:['معرّف Chatly','Chatly ID','Chatly ID'],idHint:['شارك معرّفك أو رمز QR ليضيفك الآخرون فوراً','Share your ID or QR code so others can add you instantly','Partagez votre ID ou votre QR pour qu’on vous ajoute instantanément'],
  idLink:['رابطك الشخصي','Your personal link','Votre lien personnel'],idQr:['رمز QR','QR code','Code QR'],share:['مشاركة','Share','Partager'],
  idNotFound:['لا مستخدم بهذا المعرّف','No user with this ID','Aucun utilisateur avec cet identifiant'],idTitle:['بطاقة Chatly ID','Chatly ID card','Carte Chatly ID'],idAddMe:['أضفني على Chatly','Add me on Chatly','Ajoutez-moi sur Chatly'],
  message:['مراسلة','Message','Message'],friend:['صديق','Friend','Ami'],addFriend:['إضافة صديق','Add friend','Ajouter'],accept:['قبول','Accept','Accepter'],
  /* polls */
  pollMultiToggle:['إجابات متعددة','Allow multiple answers','Réponses multiples'],pollDuration:['مدة التصويت','Poll duration','Durée du sondage'],pollNoLimit:['بدون حد','No limit','Sans limite'],
  poll5m:['5 دقائق','5 minutes','5 minutes'],poll1h:['ساعة واحدة','1 hour','1 heure'],poll1d:['يوم واحد','1 day','1 jour'],poll3d:['3 أيام','3 days','3 jours'],poll7d:['7 أيام','7 days','7 jours'],
  pollVoted:['تم تسجيل صوتك','Vote recorded','Vote enregistré'],pollClose:['إغلاق التصويت','Close poll','Clôturer le sondage'],pollClosed:['مغلق','Closed','Clôturé'],
  pollEnds:['ينتهي','Ends','Fin'],pollEnded:['انتهى التصويت','Poll ended','Sondage terminé'],pollOne:['إجابة واحدة','Single answer','Une réponse'],pollMany:['إجابات متعددة','Multiple answers','Réponses multiples'],
  pollCreator:['بواسطة','by','par'],pollNeed2:['أضف خيارين على الأقل','Add at least two options','Ajoutez au moins deux options'],pollCreate:['إنشاء الاستطلاع','Create poll','Créer le sondage'],
  pollMax:['الحد الأقصى 10 خيارات','Maximum 10 options','Maximum 10 options'],pollChoice:['اختر إجاباتك','Choose your answers','Choisissez vos réponses'],
  vote:['تصويت','Vote','Voter'],pollNew:['استطلاع جديد','New poll','Nouveau sondage'],
  /* voice/video call labels fallback */
  startChat:['ابدأ محادثة','Start chatting','Commencez à discuter']
});

/* ---------------- settings ---------------- */
const DEF={
  theme:'system',accent:'#4c7dff',accent2:'#7c5cff',blur:28,glow:0.6,density:'comfortable',wallpaper:'aurora',chatWallpaper:'',
  motion:true,adaptive:true,deliveryMode:'readable',
  focus:{dnd:false,quietStart:'',quietEnd:'',tzOffset:0,muteGroups:false,muteChannels:false,importantOnly:false},
  privacy:{lastSeen:'everyone',online:true,readReceipts:true,profilePhoto:'everyone',phoneSearch:false},
  translate:{target:'ar'},notifications:{sound:true,preview:true}
};
const WALLPAPERS=['aurora','midnight','ocean','sunset','forest','rose','mesh','plain'];
const foldStyleKey='v2s';
function copyS(s){return JSON.parse(JSON.stringify(s));}
function mergeS(base,patch){
  const out=copyS(base&&typeof base==='object'?base:DEF);
  if(!patch||typeof patch!=='object')return out;
  const pick=(v,allowed,fb)=>allowed.includes(v)?v:fb;
  const num=(v,min,max,fb)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fb};
  const hex=(v,fb)=>typeof v==='string'&&/^#[0-9a-fA-F]{6}$/.test(v)?v.toLowerCase():fb;
  const bool=(v,fb)=>typeof v==='boolean'?v:fb;
  if(patch.theme!==undefined)out.theme=pick(patch.theme,['light','dark','system'],out.theme);
  if(patch.accent!==undefined)out.accent=hex(patch.accent,out.accent);
  if(patch.accent2!==undefined)out.accent2=hex(patch.accent2,out.accent2);
  if(patch.blur!==undefined)out.blur=num(patch.blur,0,48,out.blur);
  if(patch.glow!==undefined)out.glow=num(patch.glow,0,1,out.glow);
  if(patch.density!==undefined)out.density=pick(patch.density,['comfortable','compact'],out.density);
  if(patch.wallpaper!==undefined)out.wallpaper=pick(patch.wallpaper,WALLPAPERS,out.wallpaper);
  if(patch.chatWallpaper!==undefined)out.chatWallpaper=pick(patch.chatWallpaper,['',...WALLPAPERS],out.chatWallpaper);
  if(patch.motion!==undefined)out.motion=bool(patch.motion,out.motion);
  if(patch.adaptive!==undefined)out.adaptive=bool(patch.adaptive,out.adaptive);
  if(patch.deliveryMode!==undefined)out.deliveryMode=pick(patch.deliveryMode,['readable','e2e'],out.deliveryMode);
  if(patch.focus&&typeof patch.focus==='object'){
    const f=patch.focus,o=out.focus;
    if(f.dnd!==undefined)o.dnd=bool(f.dnd,o.dnd);
    if(f.quietStart!==undefined)o.quietStart=(typeof f.quietStart==='string'&&(/^$/.test(f.quietStart)||/^([01]\d|2[0-3]):[0-5]\d$/.test(f.quietStart)))?f.quietStart:o.quietStart;
    if(f.quietEnd!==undefined)o.quietEnd=(typeof f.quietEnd==='string'&&(/^$/.test(f.quietEnd)||/^([01]\d|2[0-3]):[0-5]\d$/.test(f.quietEnd)))?f.quietEnd:o.quietEnd;
    if(f.tzOffset!==undefined)o.tzOffset=num(f.tzOffset,-840,840,o.tzOffset);
    if(f.muteGroups!==undefined)o.muteGroups=bool(f.muteGroups,o.muteGroups);
    if(f.muteChannels!==undefined)o.muteChannels=bool(f.muteChannels,o.muteChannels);
    if(f.importantOnly!==undefined)o.importantOnly=bool(f.importantOnly,o.importantOnly);
  }
  if(patch.privacy&&typeof patch.privacy==='object'){
    const p=patch.privacy,o=out.privacy;
    if(p.lastSeen!==undefined)o.lastSeen=pick(p.lastSeen,['everyone','friends','nobody'],o.lastSeen);
    if(p.profilePhoto!==undefined)o.profilePhoto=pick(p.profilePhoto,['everyone','friends','nobody'],o.profilePhoto);
    if(p.online!==undefined)o.online=bool(p.online,o.online);
    if(p.readReceipts!==undefined)o.readReceipts=bool(p.readReceipts,o.readReceipts);
    if(p.phoneSearch!==undefined)o.phoneSearch=bool(p.phoneSearch,o.phoneSearch);
  }
  if(patch.translate&&typeof patch.translate==='object'&&patch.translate.target!==undefined)out.translate.target=pick(patch.translate.target,['ar','en','fr','darja','fusha'],out.translate.target);
  if(patch.notifications&&typeof patch.notifications==='object'){
    if(patch.notifications.sound!==undefined)out.notifications.sound=bool(patch.notifications.sound,out.notifications.sound);
    if(patch.notifications.preview!==undefined)out.notifications.preview=bool(patch.notifications.preview,out.notifications.preview);
  }
  return out;
}
function v2Low(){
  try{
    if(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=2)return true;
    if(navigator.deviceMemory&&navigator.deviceMemory<=2)return true;
    if(navigator.connection?.saveData)return true;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return true;
  }catch{}
  return false;
}
function saveLocalS(){try{localStorage[foldStyleKey]=JSON.stringify(V2.s)}catch{}}
function loadLocalS(){
  let stored=null;try{stored=JSON.parse(localStorage[foldStyleKey]||'null')}catch{}
  if(stored&&typeof stored==='object'){V2.migrated=true;V2.fromLocal=true;return mergeS(DEF,stored);}
  const legacy=store('theme')||store('accent')||store('blur')||store('glow')||store('fx');
  V2.migrated=!!legacy;V2.fromLocal=!!legacy;
  const s=mergeS(DEF,{});
  if(legacy){
    s.theme=store('theme')||'system';s.accent=store('accent')||s.accent;
    if(store('blur')!=null)s.blur=store('blur');if(store('glow')!=null)s.glow=store('glow');
    s.motion=store('fx')!=='off';
    if(localStorage['lite']==='1'){/* regular data-saver toggle handled separately */}
  }
  return mergeS(DEF,s);
}
function readable(){return V2.s?.deliveryMode!=='e2e';}
function v2Apply(){
  if(!V2.s)return;
  const s=V2.s,d=document.documentElement,m=s.theme==='light'||s.theme==='dark'||s.theme==='system'?s.theme:'system';
  d.dataset.themeMode=m;
  d.dataset.theme=m==='system'?(dark.matches?'dark':'light'):m;
  d.dataset.wallpaper=s.wallpaper;
  if(s.chatWallpaper)d.dataset.chatWallpaper=s.chatWallpaper;else delete d.dataset.chatWallpaper;
  d.dataset.density=s.density;
  d.dataset.motion=s.motion?'on':'off';
  d.style.setProperty('--accent',s.accent);
  d.style.setProperty('--accent2',s.accent2);
  d.style.setProperty('--blur',s.blur+'px');
  d.style.setProperty('--glow',String(s.glow));
  /* mirror legacy keys so base widgets stay in sync */
  try{store('theme',m);store('accent',s.accent);store('blur',String(s.blur));store('glow',String(s.glow));store('fx',s.motion?'on':'off');store('sound',s.notifications.sound?'on':'off')}catch{}
  document.body.classList.toggle('low-perf',!!(s.adaptive&&v2Low()));
  if(typeof window.applyLite==='function')window.applyLite();
}
window.look=function look(){
  const th=store('theme');
  if(V2.s&&['light','dark','system'].includes(th)&&th!==V2.s.theme){V2.s.theme=th;saveLocalS();v2Save({theme:th},true);}
  v2Apply();
};
window.applyLite=function applyLite(){
  document.body.classList.toggle('lite',!!liteOn);
  document.body.classList.toggle('low-perf',!!(V2.s&&V2.s.adaptive&&v2Low()));
};

let pushTimer=null,pushSeq=0,lastPushAt=0;
async function pushSettings(immediate){
  if(!me?.username)return;
  clearTimeout(pushTimer);
  const run=async()=>{
    const seq=++pushSeq;V2.pushing=true;
    try{
      const r=await O.api('/chat/settings',{settings:V2.s});
      V2.pushing=false;lastPushAt=Date.now();
      if(seq===pushSeq&&r?.settings&&!V2._dirty){V2.s=mergeS(V2.s,r.settings);saveLocalS();v2Apply();}
    }catch{V2.pushing=false;}
  };
  if(immediate)return run();
  pushTimer=setTimeout(run,450);
}
function v2Save(patch,immediate){
  V2.s=mergeS(V2.s,patch||{});
  saveLocalS();v2Apply();V2._dirty=true;
  const p=pushSettings(!!immediate).then(()=>{V2._dirty=false;});
  return p;
}
async function loadSettingsOnce(force){
  if(V2.settingsLoaded&&!force)return;
  if(!me?.username)return;
  try{
    const r=await O.api('/chat/settings');
    if(!V2.settingsLoaded){
      V2.settingsLoaded=true;
      if(!V2.fromLocal && r?.settings){V2.s=mergeS(V2.s,r.settings);saveLocalS();v2Apply();}
      else if(V2.fromLocal && r?.settings){
        /* migrate local/legacy preferences to the server, keeping any newer server-only fields */
        const local=copyS(V2.s);V2.s=mergeS(r.settings,local);saveLocalS();v2Apply();pushSettings(true);
      }
    }
  }catch{V2.settingsLoaded=true;}
}
function adoptServerSettings(s){
  if(!s||V2.pushing||V2._dirty)return;
  if(Date.now()-lastPushAt<1200)return;
  V2.s=mergeS(V2.s,s);saveLocalS();v2Apply();
  if(view==='settings'&&!dlg.open&&document.activeElement?.tagName!=='INPUT'&&document.activeElement?.tagName!=='TEXTAREA'){try{render()}catch{}}
}
function quietNow(f){
  if(!f||!f.quietStart||!f.quietEnd)return false;
  const now=new Date(),cur=now.getHours()*60+now.getMinutes();
  const [sh,sm]=f.quietStart.split(':').map(Number),[eh,em]=f.quietEnd.split(':').map(Number);
  const s=sh*60+sm,e=eh*60+em;
  if(s===e)return false;
  return s<e?(cur>=s&&cur<e):(cur>=s||cur<e);
}

/* ---------------- fail: show real server messages in the UI language ---------------- */
window.fail=function fail(e){
  const msg=String(e?.message||'');
  const tr=msg&&T[msg]&&T[msg][L];
  toast(tr||msg||t('error'));
};

/* ---------------- 2FA-aware api ---------------- */
function ask2fa(bad){
  return new Promise(res=>{
    let done=false;
    const finish=v=>{if(done)return;done=true;dlg.onclose=null;res(v);};
    const inp=el('input');inp.inputMode='numeric';inp.autocomplete='one-time-code';inp.placeholder='123456';inp.dir='ltr';inp.maxLength=16;
    const err=bad?el('div','dim',t('twofaBad')):'';
    const ok=()=>{const v=inp.value.trim();if(!v)return;finish(v);dlg.close();};
    sheet('twofaTitle',el('div','dim',t('twofaLoginHint')),err,inp,
      el('div','row',btn(t('close'),()=>{finish(null);dlg.close();}),btn(t('verify'),ok,'primary')));
    dlg.onclose=()=>finish(null);
    inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();ok()}};
    setTimeout(()=>inp.focus(),60);
  });
}
window.api=async function api(path,body){
  if(path==='/auth/login'&&body&&typeof body==='object'&&body.password&&body.code===undefined){
    let r=await O.api(path,body),tries=0;
    while(r&&r.twofa){
      const code=await ask2fa(tries>0);
      if(code==null)throw Object.assign(new Error('error'),{status:401});
      try{r=await O.api(path,{...body,code});}
      catch(e){if(e.status===400||e.status===401){tries++;if(tries>=5)throw e;r={twofa:true};continue;}throw e;}
    }
    return r;
  }
  return O.api(path,body);
};

/* ---------------- deep link /id/:username ---------------- */
try{
  const m=/^\/id\/([A-Za-z0-9_]{3,20})\/?$/.exec(location.pathname);
  if(m)V2.pendingId=m[1].toLowerCase();
}catch{}

/* expose internals to later parts (same closure via window.__v2i) */
window.__v2i={O,V2,DEF,I2,mergeS,copyS,v2Apply,v2Save,pushSettings,loadSettingsOnce,adoptServerSettings,quietNow,readable,v2Low,saveLocalS,loadLocalS,foldStyleKey};
})();


/* ==================== 02_chat.js ==================== */
/* Chatly v2 — chat core: readable delivery, messages, polls, voice, translate */
(()=>{
'use strict';
const {O,V2,readable,quietNow}=window.__v2i;
const U=window.__v2u=window.__v2u||{};
const L2=window.__v2i;
Object.assign(T,{
  newMessage:['رسالة جديدة','New message','Nouveau message'],
  aiOff:['الميزة غير مفعّلة على الخادم حالياً','AI feature is not configured on the server','Fonction IA non configurée sur le serveur'],
  moreAct:['المزيد','More','Plus'],
  pollBox:['استطلاع','Poll','Sondage'],
  viewOnce:['عرض الصورة','View photo','Voir la photo'],
  tapPlay:['اضغط للتشغيل','Tap to play','Touchez pour lire'],
  filedl:['تحميل الملف','Download file','Télécharger le fichier'],
  transResult:['النتيجة','Result','Résultat'],
  savedTo:['تم الحفظ في الخزنة ✓','Saved to Vault ✓','Enregistré dans le coffre ✓'],
  pollLoading:['جارٍ التحميل…','Loading…','Chargement…'],
  jump:['انتقال','Jump','Aller'],
  sticker:['ملصق','Sticker','Autocollant'],poll2:['استطلاع','Poll','Sondage']
});
const isFeat=k=>k==='poll2'||FEATURE.has(k);
U.isFeat=isFeat;
const REACT=['❤️','😂','👍','😮','😢','🙏'];
const closeMenu=()=>{document.querySelector('.menu')?.remove();};
const openMenu=(x,y,items)=>{
  menu(x,y,items);
  const m=document.querySelector('.menu');
  if(m)m.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>setTimeout(closeMenu,0)));
  return m;
};
U.closeMenu=closeMenu;U.openMenu=openMenu;
const langLabel=to=>({ar:'العربية',en:'English',fr:'Français',darja:t('toDarja'),fusha:t('toFusha')}[to]||to);
const displayText=m=>{
  if(!m)return null;
  if(decrypted.has(m.clientId))return decrypted.get(m.clientId);
  const raw=String(m.body??'');
  if(!m.kind&&!m.media&&!raw.startsWith('e2e'))return raw;
  return null;
};
U.displayText=displayText;

/* ---------------- delivery: readable (server-readable) vs e2e ---------------- */
window.seal=async function seal(to,m){
  if(readable())return String(m.body??'');
  return O.seal(to,m);
};
window.sealOwn=async function sealOwn(id,text){
  if(readable())return String(text??'');
  return O.sealOwn(id,text);
};
window.sealTo=async function sealTo(to,id,text){
  if(readable())return String(text??'');
  return O.sealTo(to,id,text);
};
window.openOwn=async function openOwn(body,id){
  if(!body)return null;
  return decodeText(body,id,me.username);
};
window.decodeText=async function decodeText(body,clientId,sender){
  if(typeof body!=='string')return null;
  if(readable()&&!body.startsWith('e2e'))return body;
  try{return await O.decodeText(body,clientId,sender);}catch{return null;}
};

/* ---------------- keys: still prepared (for switching to E2E), silent in readable mode ---------------- */
window.setupKeys=async function setupKeys(){
  const silent=readable();
  try{
    if(!crypto?.subtle){if(silent)return;return toast(t('noCrypto'));}
    const saved=await idb('readonly',s=>s.get(me.email));
    let rec;
    if(!saved){
      const g=await E2E.generate();rec=withKeys({},[g],[],getDid());
    }else{
      const ring=[],leg=[];
      for(const k of keyPubList(saved)){if(await canExport(k.privateKey))ring.push(k);else leg.push(k)}
      for(const k of legacyList(saved))if(!ring.some(x=>x.pub===k.pub)&&!leg.some(x=>x.pub===k.pub))leg.push(k);
      if(!ring.length){const g=await E2E.generate();ring.unshift(g)}
      rec=withKeys(saved,ring,leg,saved.deviceId||getDid());
    }
    rec.deviceId=rec.deviceId||getDid();store('did',rec.deviceId);
    await idb('readwrite',s=>s.put(rec,me.email));
    myKey=rec;
    let prevPub=null;try{prevPub=(await api('/chat/key',{})).key}catch{}
    try{await api('/chat/key',{key:rec.pub,deviceId:rec.deviceId})}catch(e){if(e.status===401&&!silent)throw e}
    if(!silent){
      try{
        const kb=await api('/chat/keybox');
        const synced=store('kbpub')===(rec.pub+'|'+me.email);
        if(!kb?.blob||(!synced&&prevPub&&prevPub!==rec.pub))keyboxPrompt();
      }catch{}
      try{if(sessionStorage.getItem('kbDone')){sessionStorage.removeItem('kbDone');toast(t('keyboxDone'))}}catch{}
    }
  }catch(e){if(!silent)throw e;}
};

/* ---------------- drafts without key requirement in readable mode ---------------- */
window.saveDraftNow=async function saveDraftNow(){
  clearTimeout(draftTimer);
  const who=peer,inp=$('text');if(!who||!inp)return;
  if(!readable()&&!myKey)return;
  const v=inp.value,cur=drafts.get(who),plain=draftText.get(who)||'';
  if(!v.trim()){
    if(!cur)return;
    drafts.delete(who);draftText.delete(who);draw();
    try{await api('/chat/drafts',{conv:who,body:''})}catch{}
    return;
  }
  if(cur&&v===plain)return;
  try{
    const sealed=await sealOwn('draft:'+who,v);
    await api('/chat/drafts',{conv:who,body:sealed});
    drafts.set(who,{conv:who,body:sealed,at:new Date().toISOString()});draftText.set(who,v);
    if(peer===who)draw();
    if(Date.now()-lastDraftToast>8000){lastDraftToast=Date.now();toast(t('draftSaved'))}
  }catch{}
};

/* ---------------- locked messages (legacy e2e without keys on this device) ---------------- */
async function unlockSheet(){
  const inp=el('input');inp.type='password';inp.placeholder=t('password');inp.autocomplete='current-password';inp.dir='ltr';
  const go=async()=>{
    const pw=inp.value;if(!pw)return;
    try{
      await O.api('/auth/password/verify',{password:pw});
      await syncKeyboxNow(pw);
      dlg.close();toast(t('unlocked'));
      for(const cid of [...shown.keys()])repaint(cid);
      paintPinBar();
    }catch(e){if(e&&e.status===400)return fail({message:'keyboxFail'});fail(e);}
  };
  sheet('unlockKeys',el('div','dim',t('unlockHint')),inp,el('div','row',btn(t('close'),()=>dlg.close()),btn(t('unlock'),go,'primary')));
  inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go().catch(fail)}};
  setTimeout(()=>inp.focus(),60);
}
U.unlockSheet=unlockSheet;
window.unseal=async function unseal(m,node,who){
  const txt=await decodeText(m.body,m.clientId,m.sender||me.username);
  if(txt===null){
    const b=btn('',()=>unlockSheet().catch(fail),'v2locked');
    b.type='button';b.append(icon('lock'),el('span','',t('lockedMsg')));
    node.replaceChildren(b);return null;
  }
  decrypted.set(m.clientId,txt);renderBody(node,txt,isG(who)||!!m.group,m);return txt;
};

/* ---------------- topics + readonly channel UI ---------------- */
function ensureBars(){
  const main=document.querySelector('main');if(!main)return;
  if(!$('topicBar')){
    const tb=el('div','row topicBar');tb.id='topicBar';tb.hidden=true;
    const rb=el('div','row roBar');rb.id='roBar';rb.hidden=true;
    $('msgs').before(rb);$('msgs').before(tb);
  }
}
function topicForSend(to){
  return isG(to)&&V2.gkind==='group'&&V2.topic?V2.topic:undefined;
}
function filterByTopic(){
  for(const[cid,e]of shown){const m=msgByCid.get(cid);if(m)paintMsg(e,m);}
  paintTopics();paintPinBar();
}
function paintTopics(){
  const bar=$('topicBar');if(!bar)return;
  if(!(isG(peer)&&V2.gkind==='group')){bar.hidden=true;bar.replaceChildren();return}
  bar.hidden=false;bar.replaceChildren();
  const all=btn('',()=>{if(V2.topic){V2.topic='';filterByTopic()}},'chip'+(V2.topic?'':' on'));
  all.type='button';all.append(icon('chat'),document.createTextNode(t('topicAll')));
  bar.append(all);
  const names=new Map();
  for(const tp of V2.topics)names.set(tp.name,{name:tp.name,count:tp.count||0});
  for(const m of msgByCid.values())if(m.topic){const cur=names.get(m.topic)||{name:m.topic,count:0};cur.count=Math.max(cur.count,0);names.set(m.topic,cur)}
  for(const x of names.values()){
    const b=btn('',()=>{V2.topic=V2.topic===x.name?'':x.name;filterByTopic()},'chip'+(V2.topic===x.name?' on':''));
    b.type='button';b.append(icon('hash'),document.createTextNode(x.name+(x.count?' '+x.count:'')));
    bar.append(b);
  }
  const add=btn(icon('plus'),()=>{
    const inp=el('input');inp.placeholder=t('topicName');inp.maxLength=30;inp.dir='auto';
    const go=()=>{const v=inp.value.trim();if(!v)return;if(!V2.topics.some(x=>x.name===v))V2.topics.unshift({name:v,count:0});V2.topic=v.slice(0,30);dlg.close();filterByTopic();};
    sheet('newTopic',inp,btn(t('save'),go,'primary'));
    inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go()}};
    setTimeout(()=>inp.focus(),60);
  },'topicAdd');
  add.type='button';add.title=t('newTopic');add.setAttribute('aria-label',t('newTopic'));
  bar.append(add);
}
U.paintTopics=paintTopics;
async function loadTopics(){
  const who=peer;if(!(isG(who)&&V2.gkind==='group')){paintTopics();return}
  try{
    const rows=await O.api('/chat/topics?group='+who.slice(2));
    if(peer!==who)return;
    V2.topics=Array.isArray(rows)?rows:[];
  }catch{V2.topics=[];}
  paintTopics();
}
function updateChannelUI(){
  try{ensureBars()}catch{}
  const app=$('app');if(!app)return;
  app.classList.toggle('readonly',!!V2.ro);
  const rb=$('roBar');
  if(rb){
    if(V2.ro&&isG(peer)){
      rb.replaceChildren(el('span','row',icon('megaphone'),el('span','',t('channelReadOnly'))));
      rb.hidden=false;
    }else{rb.hidden=true;rb.replaceChildren();}
  }
  paintTopics();
}

/* ---------------- outbox / deliver / send ---------------- */
window.flushOutbox=async function flushOutbox(){
  if(!outbox.length||!navigator.onLine)return;
  if(!readable()&&!myKey)return;
  for(const it of [...outbox]){
    try{
      const sealed=await seal(it.to,it.m);
      await api('/chat/send',{...target(it.to),clientId:it.m.clientId,body:sealed,replyTo:it.m.replyTo,sticker:it.m.sticker?true:undefined,kind:FEATURE.has(it.m.kind)?it.m.kind:undefined,silent:it.m.silent?true:undefined,topic:it.m._topic??topicForSend(it.to)});
      outbox=outbox.filter(x=>x.clientId!==it.m.clientId);saveOutbox();
      if(it.to===peer)show({...it.m,sender:me.username,at:it.m.at||new Date(),...(isSaved(it.to)?{saved:true}:{})},'✓');
      await refresh();
    }catch(e){
      if(!e.status||e.status>=500)break;
      outbox=outbox.filter(x=>x.clientId!==it.m.clientId);saveOutbox();
      if(it.to===peer)show({...it.m,sender:me.username,at:it.m.at||new Date()},'! '+t('retry'));
    }
  }
};
window.deliver=async function deliver(to,m,tries=0){
  const topic=m._topic??(to.startsWith('g:')?topicForSend(to):undefined);
  const msg={...m,sender:me.username,at:m.at||new Date(),...(isSaved(to)?{saved:true}:{}),...(topic?{topic}:{})};
  decrypted.set(msg.clientId,String(msg.body??''));
  if(to===peer)show(msg,navigator.onLine?'…':'⏳');
  if(!navigator.onLine){addOutbox(to,msg);return}
  try{
    const sealed=await seal(to,msg);
    const body={...target(to),clientId:msg.clientId,body:sealed,replyTo:msg.replyTo??null,sticker:msg.sticker?true:undefined,kind:FEATURE.has(msg.kind)?msg.kind:undefined,silent:msg.silent?true:undefined,...(topic?{topic}:{})};
    await api('/chat/send',body);
    if(to===peer)show({...msg,body:sealed},'✓');
    await refresh();
  }catch(e){
    if((!e.status||e.status>=500)&&tries<4)return setTimeout(()=>deliver(to,m,tries+1),1000*2**tries);
    if(!e.status||e.status>=500){addOutbox(to,msg);return}
    fail(e);
    if(to===peer){const el2=show(msg,'! '+t('retry'));if(el2)el2.onclick=()=>deliver(to,m)}
  }
};
window.sendNow=function sendNow(){
  if(V2.ro){toast(t('channelReadOnly'));return}
  const inp=$('text'),body=inp.value.trim();if(!body||!peer)return;
  const rep=replyTo,to=peer;const topic=to.startsWith('g:')?topicForSend(to):undefined;
  inp.value='';clearReply();$('mentionBar').hidden=true;
  saveDraftNow().catch(()=>{});
  const m={clientId:uuid(),body,sender:me.username,replyTo:rep?.seq??null,reply:rep?{seq:rep.seq,clientId:rep.clientId,body:rep.body,kind:rep.kind,sender:rep.sender}:null,silent:silentOn||undefined};
  if(topic)m._topic=topic;
  deliver(to,m);
};

/* ---------------- pinned bar ---------------- */
window.paintPinBar=function paintPinBar(){
  const bar=$('pinBar');if(!bar)return;
  const pins=[...msgByCid.values()].filter(m=>m.pinned&&m.seq).sort((a,b)=>b.seq-a.seq);
  if(!pins.length||!peer){bar.hidden=true;bar.replaceChildren();return}
  const p=pins[0];
  let prev;
  if(p.kind==='poll2')prev=p.poll?.question||String(p.body||'');
  else if(FEATURE.has(p.kind))prev=t(p.kind);
  else prev=decrypted.get(p.clientId)||(p.media?t(p.kind||'image'):(String(p.body||'').startsWith('e2e')?t('enc'):p.body));
  const lead=el('span','row');lead.append(icon('pin'));
  const jump=btn(icon('arrowUp'),()=>scrollToMsg(p.seq),'tool');jump.title=t('jump');
  const unpin=btn(icon('x'),async()=>{try{await api('/chat/pin',{seq:p.seq,pinned:false});p.pinned=false;paintPinBar()}catch(e){fail(e)}},'tool');
  bar.replaceChildren(lead,el('div','grow',el('b','',t('pinnedMsg')+(pins.length>1?' ('+pins.length+')':'')),el('div','dim cut',String(prev||'').slice(0,100))),jump,unpin);
  bar.hidden=false;
};

/* ---------------- notifications ---------------- */
window.notify=function notify(body,key,title='Chatly'){
  const s=V2.s||{focus:{},notifications:{preview:true}};
  const f=s.focus||{};
  const imp=!!(key&&prefsMap.get(key)?.important);
  if(!imp){
    if(f.dnd)return;
    if(quietNow(f))return;
  }
  if(key&&muted(key)&&!imp)return;
  if(key&&!imp){
    if(f.importantOnly)return;
    let kind='direct';
    if(key.startsWith('g:')){const c=chats.find(x=>x.username===key);kind=(c?.convKind==='channel'||V2.chanSet?.has(key.slice(2)))?'channel':'group';}
    if(kind==='group'&&f.muteGroups)return;
    if(kind==='channel'&&f.muteChannels)return;
  }
  if(locked)body='🔒 '+t('lockTitle');
  else if(s.notifications&&s.notifications.preview===false)body=T.newMessage[L]||T.newMessage[1];
  if(AND&&document.hidden)return;
  chime();
  if(!document.hidden)return;
  if(DESK?.notify){DESK.notify(title||'Chatly',body);return}
  if(window.Notification?.permission==='granted'){
    try{const n=new Notification(title||'Chatly',{body,icon:'/icon-192.png',tag:key||'chatly'});n.onclick=()=>{window.focus();DESK?.focus?.()};}catch{}
  }
};

/* ---------------- open / close / refresh / history wrappers ---------------- */
window.open=async function open(username,name){
  stopVoice();
  V2.gkind=null;V2.ro=false;V2.topic='';V2.topics=[];V2.group=null;V2.chanAdmin=false;
  const p=O.open(username,name);
  const isGroup=isG(username);
  if(isGroup){
    const gid=username.slice(2);
    O.api('/chat/group?id='+gid).then(g=>{
      if(peer!==username)return;
      V2.group=g;V2.gkind=g.kind==='channel'?'channel':'group';V2.chanAdmin=!!g.admin;
      if(V2.gkind==='channel'){V2.ro=!V2.chanAdmin;}
      updateChannelUI();
      if(V2.gkind==='group')loadTopics();
      paintHead();
    }).catch(()=>{});
  }else{
    updateChannelUI();
  }
  try{await p;}catch(e){}
  if(peer!==username)return;
  if(isG(username)){
    const c=chats.find(x=>x.username===username);
    if(c?.convKind==='channel'&&V2.gkind!=='channel'){/* refresh will resolve */}
  }
  updateChannelUI();
};
window.close=function close(){
  stopVoice();
  O.close();
  V2.gkind=null;V2.ro=false;V2.topic='';V2.topics=[];V2.group=null;V2.chanAdmin=false;
  const app=$('app');if(app)app.classList.remove('readonly');
  const rb=$('roBar');if(rb){rb.hidden=true;rb.replaceChildren();}
  const tb=$('topicBar');if(tb){tb.hidden=true;tb.replaceChildren();}
  closeMenu();
};
window.refresh=async function refresh(){
  try{
    await O.refresh();
  }finally{
    V2.chanSet=new Set(chats.filter(c=>c.convKind==='channel').map(c=>c.username.slice(2)));
    if(peer&&isG(peer)&&peer.startsWith('g:')){
      const c=chats.find(x=>x.username===peer);
      if(c){
        if(c.convKind==='channel'){V2.gkind='channel';if(!V2.group)V2.chanAdmin=!!c.admin;V2.ro=!V2.chanAdmin;}
        else if(c.convKind==='group'&&V2.gkind!=='group'){V2.gkind='group';}
      }
      updateChannelUI();
    }
  }
};
window.history=async function history(){
  const who=peer;
  await O.history();
  if(who!==peer||!who)return;
  if(isG(who)&&(V2.gkind==='channel'||V2.chanSet.has(who.slice(2)))){
    const gid=who.slice(2);
    const msgs=[...msgByCid.values()].filter(m=>m.seq).slice(-40);
    for(const m of msgs){
      O.api('/chat/channel/view',{id:gid,seq:m.seq}).then(r=>{
        if(peer!==who)return;
        if(typeof r?.views==='number'&&m._views!==r.views){m._views=r.views;repaint(m.clientId);}
      }).catch(()=>{});
    }
  }
};
function stopVoice(){
  if(V2.voice){
    try{V2.voice.audio?.pause()}catch{}
    V2.voice=null;
  }
}
U.stopVoice=stopVoice;

/* ---------------- message painting ---------------- */
function paintMsgV2(e,m){
  const mine=m.sender===me.username;
  if(isG(peer)&&V2.gkind==='group'&&V2.topic&&m.topic!==V2.topic){e.hidden=true;e.replaceChildren();e.className='m';return}
  e.hidden=false;
  const group=isG(peer)||!!m.group;
  e.className='m'+(mine?' me':'')+(m.kind==='sticker'?' sticker':'')+(m.seq&&m.seq===hlSeq?' hl':'');
  e.replaceChildren();
  if(group&&!mine)e.append(el('b','dim',rel.find(r=>r.username===m.sender)?.name||('@'+m.sender)));
  if(m.reply)e.append(quoteEl(m.reply));
  const feat=isFeat(m.kind)&&!m.media;
  const raw=String(m.body??'');
  let txt=decrypted.has(m.clientId)?decrypted.get(m.clientId):(!feat&&!m.media&&!raw.startsWith('e2e')?raw:null);
  if(feat){
    renderFeature(e,m);
  }else if(m.media){
    e.append(attachment(m,mine));
  }else if(m.kind==='sticker'){
    const st=el('span','stk',txt==null?(raw.startsWith('e2e')?'…':raw):txt);st.dir='auto';e.append(st);
    if(txt==null&&raw.startsWith('e2e'))unseal(m,st,peer).then(x=>{if(x!=null){onDecoded(m,x);repaint(m.clientId)}});
  }else{
    const span=el('span','');span.dir='auto';e.append(span);
    if(txt!=null){
      if(!decrypted.has(m.clientId)){decrypted.set(m.clientId,txt);onDecoded(m,txt);}
      renderBody(span,txt,group,m);
      try{wordFx(e,m,txt)}catch{}
    }else if(raw.startsWith('e2e')){
      span.textContent='…';
      unseal(m,span,peer).then(x=>{if(x!=null){onDecoded(m,x);repaint(m.clientId)}});
    }else{
      decrypted.set(m.clientId,raw);renderBody(span,raw,group,m);onDecoded(m,raw);try{wordFx(e,m,raw)}catch{}
    }
  }
  /* inline translation (explicit) */
  if(!feat&&!m.media&&txt!=null){
    const tr=V2.trans.get(m.clientId);
    if(tr){
      const head=el('div','v2transHead row');
      head.append(icon('translate'),el('span','',t('translatedBy')+' · '+langLabel(tr.to)),el('span','grow'));
      const cp=btn(icon('copy'),()=>navigator.clipboard.writeText(tr.text).then(()=>toast(t('copied'))).catch(()=>{}),'tool');cp.title=t('copy');
      const rm=btn(icon('x'),()=>{V2.trans.delete(m.clientId);repaint(m.clientId)},'tool');rm.title=t('removeTranslation');
      head.append(cp,rm);
      const body=el('div','v2transBody',tr.text);body.dir='auto';
      e.append(el('div','v2trans',head,body));
    }
  }
  if(m.reactions?.length){
    const rx=el('div','rx');
    for(const r of m.reactions)rx.append(btn(r.emoji+(r.users.length>1?' '+r.users.length:''),()=>react(m,r.emoji),'rxb'+(r.users.includes(me.username)?' mine':'')));
    e.append(rx);
  }
  /* footer */
  const sm=el('small');
  sm.append(document.createTextNode(time(m.at||Date.now())));
  if(m.editedAt)sm.append(document.createTextNode(' · '+t('edited')));
  if(m.silent)sm.append(icon('moon'));
  const isChannel=(m.group&&V2.chanSet.has(String(m.group)))||(isG(peer)&&(V2.gkind==='channel'||V2.chanSet.has(peer.slice(2))));
  if(isChannel)sm.append(el('span','v2views',icon('eye'),String(m._views??m.views??0)));
  if(mine)sm.append(document.createTextNode(' '+(m.read?'✓✓':(m._mark??(m.seq?'✓':'…')))));
  e.append(sm);
  /* floating actions */
  const acts=el('div','acts');
  const act=(ic,title,fn)=>{const b=btn(icon(ic),fn,'tool');b.title=title;b.setAttribute('aria-label',title);return b};
  if(!V2.ro)acts.append(act('reply',t('reply'),()=>setReply(m)));
  acts.append(act('smile',T.react?t('react'):'React',()=>openReactMenu(m,e)));
  if(txt!=null&&!feat&&!m.media)acts.append(act('translate',t('translate'),()=>translateSheet(txt,m).catch(fail)));
  acts.append(act('more',t('moreAct'),()=>{const r=e.getBoundingClientRect();msgMenu({preventDefault(){},stopPropagation(){},clientX:r.left,clientY:r.bottom+6},m,e);}));
  e.append(acts);
  e.oncontextmenu=ev=>msgMenu(ev,m,e);
}
window.paintMsg=function paintMsg(e,m){paintMsgV2(e,m)};

function openReactMenu(m,anchor){
  const r=anchor.getBoundingClientRect();
  const row=el('div','reactRow',...REACT.map(em=>btn(em,()=>react(m,em))));
  const items=[row];
  if(!V2.ro)items.push(btn(el('span','row',icon('smile'),el('span','',t('reply'))),()=>setReply(m)));
  openMenu(Math.max(6,r.left),Math.max(6,r.top-54),items);
}

/* ---------------- message menu ---------------- */
function saveMsgToVault(m,txt){
  return (async()=>{
    if(m.media){
      if(m.kind==='video')return toast(t('vaultCantVideo'));
      if(m.kind==='once')return toast(t('cannot'));
      const kind=m.kind==='voice'?'voice':(m.kind==='image'?'image':'file');
      const r=await fetch('/media/file/'+m.media);if(!r.ok)throw new Error('error');
      const blob=await r.blob();
      await upload('/chat/vault/upload?'+new URLSearchParams({kind,name:m.name||m.media}),blob);
      toast(t('savedToVault'));if(view==='vault')loadVault(true).catch(()=>{});
      return;
    }
    if(txt==null)return toast(t('error'));
    const source={from:m.group||peer||m.sender,sender:m.sender,seq:m.seq||null,clientId:m.clientId};
    await api('/chat/vault',{kind:'note',title:txt.slice(0,60),body:txt,source});
    toast(t('savedToVault'));if(view==='vault')loadVault(true).catch(()=>{});
  })();
}
U.saveMsgToVault=saveMsgToVault;

function reportSheet(m){
  let reason='spam';
  const reasons=[['spam','rp_spam'],['abuse','rp_abuse'],['fake','rp_fake'],['scam','rp_scam'],['other','rp_other']];
  const seg=el('div','v2seg');
  const paint=()=>{seg.replaceChildren(...reasons.map(([v,k])=>btn(t(k),()=>{reason=v;paint()},reason===v?'on':'')))};
  paint();
  const note=el('input');note.placeholder=t('reportNote');note.maxLength=500;note.dir='auto';
  sheet('report',el('div','dim',t('reportReason')),seg,note,btn(t('report'),async()=>{
    const body={reason,note:note.value.trim(),...(m.seq?{seq:m.seq}:{}),...(m.group?{group:m.group}:{}),...(m.sender&&m.sender!==me.username?{username:m.sender}:{})};
    await api('/chat/report',body);dlg.close();toast(t('reported'));
  },'primary'));
}
U.reportSheet=reportSheet;

window.msgMenu=function msgMenu(ev,m,e){
  ev.preventDefault();ev.stopPropagation();
  const txt=displayText(m)??(m.kind==='poll2'?String(m.body||''):null);
  const mine=m.sender===me.username,feat=isFeat(m.kind);
  const items=[el('div','reactRow',...REACT.map(em=>btn(em,()=>react(m,em))))];
  const mi=(ic,label,fn)=>btn(el('span','row',icon(ic),el('span','',label)),fn);
  if(txt&&!m.media&&!feat)items.push(mi('copy',t('copy'),()=>navigator.clipboard.writeText(txt).then(()=>toast(t('copied'))).catch(()=>{})));
  if(!V2.ro)items.push(mi('reply',t('reply'),()=>setReply(m)));
  if(m.kind==='voice'&&m.media)items.push(mi('type',t('voiceTranscribe'),()=>transcribeSheet(m).catch(fail)));
  if(txt&&!m.media&&!feat){
    items.push(mi('translate',t('translate'),()=>translateSheet(txt,m).catch(fail)));
    if(/https?:\/\/[^\s<>"']+/i.test(txt))items.push(mi('shield',t('linkCheck'),()=>linkCheckSheet(txt).catch(fail)));
  }
  if(!V2.ro&&!feat)items.push(mi('forward',t('forward'),()=>forwardSheet(m)));
  if((txt||m.media)&&m.kind!=='poll2'&&m.kind!=='event'&&m.kind!=='list'){
    items.push(mi('bookmark',t('saveToVault'),()=>saveMsgToVault(m,txt).catch(fail)));
  }
  if(mine&&!m.media&&m.kind!=='sticker'&&!feat)items.push(mi('edit',t('edit'),()=>editMsg(m)));
  if(m.seq)items.push(mi('pin',m.pinned?t('unpin'):t('pin'),()=>togglePin(m)));
  if(!mine)items.push(mi('flag',t('report'),()=>reportSheet(m)));
  if(mine)items.push(mi('trash',t('del'),async()=>{closeMenu();if(confirm(t('sure')))await api('/chat/delete',{clientId:m.clientId});}));
  openMenu(ev.clientX,ev.clientY,items);
};

/* ---------------- attachments: voice player / video / file / view-once / images ---------------- */
function hashStr(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0;}
const fmtDur=s=>{s=Math.max(0,Math.round(Number(s)||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};

function voiceEl(m){
  const src='/media/file/'+m.media;
  const wrap=el('div','v2voice');
  const play=el('button','vplay');play.type='button';play.append(icon('play'));play.title=t('voice')||'Voice';
  const bars=el('div','vbars');const h=hashStr(String(m.media||m.clientId));
  const N=32;for(let i=0;i<N;i++){const b=el('i');const v=24+((h>>>(i%16))^((i*37+h)%53))%72;b.style.setProperty('--h',String(Math.min(100,v)/100));bars.append(b)}
  const tm=el('span','vtime','0:00');
  const sp=el('button','vspeed','1×');sp.type='button';sp.title=t('speed');
  const tr=el('button','vtr');tr.type='button';tr.append(icon('type'));tr.title=t('voiceTranscribe');tr.setAttribute('aria-label',tr.title);
  tr.onclick=ev=>{ev.stopPropagation();transcribeSheet(m).catch(fail)};
  wrap.append(play,bars,tm,sp,tr);
  const speeds=[1,1.25,1.5,2];let si=0,a=null,ended=false,pendingSeek=null;
  const paint=n=>{const on=Math.round(n*N);[...bars.children].forEach((b,i)=>b.classList.toggle('on',i<on))};
  const reset=()=>{play.classList.remove('playing');play.replaceChildren(icon('play'));paint(0);tm.textContent='0:00';};
  const ensure=()=>{
    if(a)return a;
    a=new Audio(src);a.preload='metadata';a.playbackRate=speeds[si];
    a.onloadedmetadata=()=>{if(Number.isFinite(a.duration))tm.textContent=fmtDur(a.duration);if(pendingSeek!=null){a.currentTime=pendingSeek*a.duration;pendingSeek=null}};
    a.ontimeupdate=()=>{const d=Number.isFinite(a.duration)&&a.duration>0?a.duration:1;paint(Math.min(1,a.currentTime/d));tm.textContent=fmtDur(a.currentTime)};
    a.onended=()=>{ended=true;reset();};
    a.onpause=()=>{if(!ended){play.classList.remove('playing');play.replaceChildren(icon('play'));}};
    a.onplay=()=>{ended=false;play.classList.add('playing');play.replaceChildren(icon('pause'));};
    return a;
  };
  const start=async(seekRatio=null)=>{
    if(V2.voice&&V2.voice.audio&&V2.voice.audio!==a){try{V2.voice.audio.pause()}catch{}}
    const au=ensure();V2.voice={audio:au};
    if(seekRatio!=null){if(Number.isFinite(au.duration)&&au.duration>0)au.currentTime=seekRatio*au.duration;else pendingSeek=seekRatio;}
    try{await au.play()}catch(e){fail(e)}
  };
  play.onclick=ev=>{
    ev.stopPropagation();
    if(a&&!a.paused){a.pause();return}
    if(a&&a.ended)a.currentTime=0;
    start().catch(fail);
  };
  bars.onclick=ev=>{
    ev.stopPropagation();const r=bars.getBoundingClientRect();if(!r.width)return;
    const ratio=Math.max(0,Math.min(1,(ev.clientX-r.left)/r.width));
    if(a&&!a.paused){const d=a.duration;if(Number.isFinite(d)&&d>0)a.currentTime=ratio*d;}
    else start(ratio).catch(fail);
  };
  sp.onclick=ev=>{ev.stopPropagation();si=(si+1)%speeds.length;sp.textContent=speeds[si]+'×';if(a)a.playbackRate=speeds[si];};
  return wrap;
}
U.voiceEl=voiceEl;

function fileSize(n){n=Number(n)||0;if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(n<10240?1:0)+' KB';return (n/1048576).toFixed(1)+' MB';}

window.attachment=function attachment(m,mine){
  const src='/media/file/'+m.media;
  if(m.kind==='voice')return voiceEl(m);
  if(m.kind==='video'){
    const v=el('video','v2vid');v.controls=true;v.playsInline=true;v.preload='metadata';v.src=src;
    return v;
  }
  if(m.kind==='file'){
    const a=el('a','v2file');a.href=src;a.download=m.name||'file';a.rel='noopener';
    a.append(el('span','ficon',icon('file')),el('span','grow',el('b','',m.name||t('file')),el('small','',(m.size?fileSize(m.size)+' · ':'')+t('filedl'))),el('span','fdl',icon('download')));
    return a;
  }
  if(m.kind==='once'){
    const b=btn('',async()=>{
      const r=await fetch(src);if(!r.ok)throw new Error((await r.json().catch(()=>({}))).message||'error');
      viewer(URL.createObjectURL(await r.blob()),false);b.disabled=true;b.replaceChildren(icon('eye'),el('span','',t('opened')));
    },'v2once');
    b.type='button';b.disabled=!!(mine||m.opened);b.append(icon('eye'),el('span','',t(m.opened||mine?'opened':'once')));
    return b;
  }
  if(liteOn){
    const b=btn('',()=>{const i=el('img');i.loading='lazy';i.decoding='async';i.src=src;i.alt=t('photo');i.onclick=()=>viewer(src);i.onload=()=>{$('msgs').scrollTop=1e9};b.replaceWith(i)},'liteImg');
    b.type='button';b.append(icon('image'),el('span','',t('tapLoad')));return b;
  }
  const i=el('img');i.loading='lazy';i.decoding='async';i.src=src;i.alt=t('photo');i.onclick=()=>viewer(src);i.onload=()=>{$('msgs').scrollTop=1e9};return i;
};

/* ---------------- translate sheet ---------------- */
window.translateSheet=async function translateSheet(text,m){
  const labels={ar:'toAr',en:'toEn',fr:'toFr',darja:'toDarja',fusha:'toFusha'};
  const targets=['ar','en','fr','darja','fusha'];
  let cur=(V2.s?.translate?.target&&targets.includes(V2.s.translate.target))?V2.s.translate.target:(L===0?'fr':(L===1?'ar':'ar'));
  const res=el('div','col');
  let lastOut='',lastTo=cur;
  const copy=icon('copy');
  const run=async to=>{
    cur=to;lastTo=to;paintTabs();
    res.replaceChildren(el('div','dim',t('translating')));
    try{
      const{text:out}=await O.api('/chat/translate',{text,to});
      if(cur!==to)return;lastOut=out;
      const body=el('div','v2transBody',out);body.dir='auto';
      const head=el('div','row');
      const cp=btn(el('span','row',icon('copy'),t('copy')),()=>navigator.clipboard.writeText(out).then(()=>toast(t('copied'))).catch(()=>{}),'v2btnGhost');
      cp.style.padding='6px 11px';cp.style.fontSize='12px';
      head.append(cp);
      if(m&&m.clientId&&m.sender!==undefined){
        const showBtn=btn(el('span','row',icon('chat'),t('showInChat')),()=>{
          V2.trans.set(m.clientId,{to,text:out,label:langLabel(to)});repaint(m.clientId);dlg.close();toast(t('done'));
        },'primary');showBtn.style.padding='6px 11px';showBtn.style.fontSize='12px';
        head.append(showBtn);
      }
      res.replaceChildren(el('div','dim',t('transResult')+' · '+langLabel(to)),el('div','panel',body),head);
    }catch(e){if(cur===to)res.replaceChildren(el('div','dim',(T[e.message]&&T[e.message][L])||e.message||t('error')))}
  };
  const tabs=el('div','v2seg');
  const paintTabs=()=>tabs.replaceChildren(...targets.map(k=>btn(t(labels[k]),()=>run(k),cur===k?'on':'')));
  paintTabs();
  const orig=el('div','panel');orig.textContent=text;orig.dir='auto';orig.style.whiteSpace='pre-wrap';
  sheet('translation',el('div','dim',t('original')),orig,el('div','dim',t('translateTo')),tabs,res);
  run(cur);
};

/* ---------------- transcribe sheet ---------------- */
window.transcribeSheet=async function transcribeSheet(m){
  const res=el('div','col'),labels={'':'transcribe',darja:'toDarja',fusha:'toFusha',fr:'toFr',en:'toEn'};
  let cur='';
  const tabs=el('div','v2seg');
  const run=async to=>{
    cur=to;paintTabs();
    res.replaceChildren(el('div','dim',t('transcribing')));
    try{
      const key=m.clientId+'|'+(to||'');let out=transcripts.get(key);
      if(out==null){
        const r=await fetch('/media/file/'+m.media);if(!r.ok)throw new Error((await r.json().catch(()=>({}))).message||'error');
        const blob=await r.blob();
        const resp=await fetch('/chat/transcribe'+(to?'?to='+encodeURIComponent(to):''),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:blob});
        const d=await resp.json().catch(()=>({}));
        if(!resp.ok){if(resp.status===503)throw Object.assign(new Error('aiOff'),{status:503});throw new Error(d.message||'error')}
        out=d.text;transcripts.set(key,out);
      }
      if(cur!==to)return;
      const body=el('div','v2transBody',out);body.dir='auto';
      const head=el('div','row');
      const cp=btn(el('span','row',icon('copy'),t('copy')),()=>navigator.clipboard.writeText(out).then(()=>toast(t('copied'))).catch(()=>{}),'v2btnGhost');
      cp.style.padding='6px 11px';cp.style.fontSize='12px';head.append(cp);
      res.replaceChildren(el('div','dim',to?t('translateTo')+': '+t(labels[to]):t('transcribe')),el('div','panel',body),head);
    }catch(e){
      if(cur!==to)return;
      const msg=e.message==='aiOff'?t('aiOff'):((T[e.message]&&T[e.message][L])||e.message||t('error'));
      res.replaceChildren(el('div','dim',msg));
    }
  };
  const paintTabs=()=>tabs.replaceChildren(...Object.keys(labels).map(to=>btn(t(labels[to]),()=>run(to),cur===to?'on':'')));
  paintTabs();
  sheet('voiceTranscribe',res,tabs);
  run('');
};

/* ---------------- polls ---------------- */
const pollBox=(box,m)=>renderPoll2(box,m);
function renderPoll2(box,m){
  box.replaceChildren();
  const p=m.poll;
  const question=(p&&p.question)||String(m.body||'');
  box.append(el('div','pollHead',icon('poll'),el('span','',question)));
  if(!p){
    box.append(el('div','pollSub',el('span','',t('poll'))));
    if(m.clientId&&m.sender===me.username)box.append(el('div','dim',t('pollLoading')));
    return;
  }
  const closed=!!p.closed||(p.closesAt&&new Date(p.closesAt).getTime()<=Date.now());
  const sub=el('div','pollSub');
  sub.append(icon(p.multi?'checkCheck':'check'),el('span','',p.multi?t('pollMany'):t('pollOne')));
  if(p.closesAt){
    const when=new Date(p.closesAt).toLocaleString(lang==='ar'?'ar-DZ':lang,{dateStyle:'short',timeStyle:'short'});
    sub.append(el('span','',(closed?t('pollEnded'):t('pollEnds'))+' · '+when));
  }else if(closed)sub.append(el('span','',t('pollEnded')));
  box.append(sub);
  const total=Number(p.total)||0;
  const mineArr=Array.isArray(p.mine)?p.mine:[];
  const pick=p.multi?(m._pick||(m._pick=new Set(mineArr))):null;
  const opts=el('div','pollOpts');
  const vote=async picks=>{
    if(m._voting)return;m._voting=true;
    try{
      const state=await O.api('/chat/polls/vote',{id:p.id,options:picks});
      m.poll=state;m._pick=null;delete m._voting;
      renderPoll2(box,m);
    }catch(e){delete m._voting;if(/انتهى/.test(String(e.message||''))){m.poll={...p,closed:true};renderPoll2(box,m);}fail(e);}
  };
  (p.options||[]).forEach((label,i)=>{
    const v=(p.votes||[]).find(x=>Number(x.i)===i)||{count:0,users:[]};
    const pct=total?Math.round((Number(v.count)||0)/total*100):0;
    const mine=p.multi?pick.has(i):mineArr.includes(i);
    const b=el('button','pollOpt'+(mine?' mine':''));
    b.type='button';b.title=(v.users||[]).join(', ');
    const fill=el('span','pollFill');fill.style.width=pct+'%';
    const chk=el('span','pollCheck');if(mine)chk.append(icon('check'));
    b.append(fill,chk,el('span','pollLabel',label),el('span','pollPct',pct+'%'));
    b.onclick=()=>{
      if(closed){toast(t('pollEnded'));return}
      if(m._voting)return;
      if(p.multi){if(pick.has(i))pick.delete(i);else pick.add(i);m._pick=pick;renderPoll2(box,m);return}
      vote([i]).catch(()=>{});
    };
    opts.append(b);
  });
  box.append(opts);
  if(p.multi&&!closed){
    box.append(el('div','dim',t('pollChoice')));
    const vb=btn(t('vote'),()=>{const picks=[...(m._pick||new Set())];if(!picks.length)return toast(t('pollChoice'));vote(picks).catch(()=>{})},'primary pollVoteBtn');
    vb.type='button';vb.disabled=!(m._pick&&m._pick.size);
    box.append(vb);
  }
  const foot=el('div','pollFoot');
  foot.append(el('span','',total+' '+t('pollVotes')));
  if(p.creator)foot.append(el('span','','· '+t('pollCreator')+' @'+p.creator));
  foot.append(el('span','grow'));
  if(closed)foot.append(el('span','pollClosedTag',t('pollClosed')));
  else if(!m._voting&&(p.creator===me.username||(isG(peer)&&groupAdmin))){
    const cb=btn(t('pollClose'),async()=>{
      try{const state=await O.api('/chat/polls/close',{id:p.id});m.poll=state;m._pick=null;renderPoll2(box,m);}catch(e){fail(e)}
    });
    cb.type='button';foot.append(cb);
  }
  box.append(foot);
}
window.renderFeature=function renderFeature(e,m){
  if(m.kind==='poll2'){
    const box=el('div','feat pollBox');
    e.append(box);
    renderPoll2(box,m);
    return;
  }
  return O.renderFeature(e,m);
};

window.featureCompose=function featureCompose(kind){
  if(kind==='poll'){
    if(!peer)return;
    if(V2.ro)return toast(t('channelReadOnly'));
    if(isSaved(peer))return toast(t('featureTitle'));
    openPollComposer();
    return;
  }
  return O.featureCompose(kind);
};

function openPollComposer(){
  const to=peer;if(!to)return;
  const q=el('input');q.placeholder=t('pollQ');q.maxLength=300;q.dir='auto';
  const opts=el('div','col');opts.style.gap='8px';
  const addOpt=()=>{
    if(opts.children.length>=10){toast(t('pollMax'));return}
    const row=el('div','row');
    const i=el('input');i.placeholder=t('pollOpt')+' '+(opts.children.length+1);i.maxLength=120;i.dir='auto';i.style.flex='1';
    const rm=btn(icon('x'),()=>{if(opts.children.length<=2)return;row.remove()},'tool');
    rm.type='button';rm.title=t('del');rm.style.width='34px';rm.style.height='34px';rm.style.padding='0';rm.style.flex='none';
    row.append(i,rm);opts.append(row);
  };
  addOpt();addOpt();
  let multi=false,silent=silentOn;
  const multiSw=el('button','v2switch'+(multi?' on':''));multiSw.type='button';multiSw.setAttribute('role','switch');multiSw.setAttribute('aria-checked','false');
  multiSw.onclick=()=>{multi=!multi;multiSw.classList.toggle('on',multi);multiSw.setAttribute('aria-checked',String(multi))};
  const silentSw=el('button','v2switch'+(silent?' on':''));silentSw.type='button';silentSw.setAttribute('role','switch');silentSw.setAttribute('aria-checked',String(silent));
  silentSw.onclick=()=>{silent=!silent;silentSw.classList.toggle('on',silent);silentSw.setAttribute('aria-checked',String(silent))};
  const dur=el('select');
  for(const[mins,k]of[[0,'pollNoLimit'],[5,'poll5m'],[60,'poll1h'],[1440,'poll1d'],[4320,'poll3d'],[10080,'poll7d']])dur.add(new Option(t(k),String(mins)));
  const swRow=(label,sw)=>el('div','v2row',el('div','grow',el('div','v2label',label)),sw);
  sheet('poll',el('label','col',el('span','dim',t('pollQ')),q),opts,
    el('div','row',btn(el('span','row',icon('plus'),t('addOption')),addOpt,'v2btnGhost')),
    swRow(t('pollMultiToggle'),multiSw),
    el('label','col',el('span','dim',t('pollDuration')),dur),
    swRow(t('silent'),silentSw),
    btn(el('span','row',icon('poll'),t('pollCreate')),async()=>{
      const question=q.value.trim();
      const options=[...opts.querySelectorAll('input')].map(x=>x.value.trim()).filter(Boolean);
      if(!question||options.length<2)return toast(t('pollNeed2'));
      if(options.length>10)return toast(t('pollMax'));
      const cid=uuid();const topic=to.startsWith('g:')?topicForSend(to):undefined;
      const payload={clientId:cid,question,options,multi,durationMin:Number(dur.value)||0,silent:silent||undefined,...target(to),...(topic?{topic}:{})};
      const res=await O.api('/chat/polls',payload);
      dlg.close();
      const grp=isG(to)?to.slice(2):null;
      const msg={seq:res.seq,clientId:cid,sender:me.username,...(grp?{group:grp}:{to}),body:question,kind:'poll2',at:new Date(),reply:null,replyTo:null,reactions:[],poll:res.poll,...(topic?{topic}:{}),silent:silent||undefined};
      if(peer===to&&res.poll)show(msg);
      refresh().catch(()=>{});
    },'primary'));
  setTimeout(()=>q.focus(),60);
}
U.openPollComposer=openPollComposer;
})();


/* ==================== 03_features.js ==================== */
/* Chatly v2 — features: smart inbox, folders, media, voice notes, groups, channels, moments */
(()=>{
'use strict';
const {O,V2,v2Save,readable}=window.__v2i;
const U=window.__v2u=window.__v2u||{};
Object.assign(T,{
  video:['فيديو','Video','Vidéo'],share:['مشاركة','Share','Partager'],delete:['حذف','Delete','Supprimer'],
  you:['أنت','You','Vous'],editFolder:['تعديل المجلد','Edit folder','Modifier le dossier'],accounts:['الحسابات على هذا الجهاز','Accounts on this device','Comptes sur cet appareil'],
  approve:['قبول','Approve','Approuver'],deny:['رفض','Deny','Refuser'],requested:['طلب معلّق','Requested','Demande envoyée'],
  readableInfoShort:['رسائل مقروءة على كل الأجهزة (TLS) — ليست تشفيراً طرفاً لطرف','Multi-device readable messages (TLS) — not end-to-end encrypted','Messages lisibles multi-appareils (TLS) — pas de chiffrement de bout en bout']
});

/* ============================================================
   SMART INBOX
============================================================ */
const BUILTIN=[
  ['all','inboxAll','chat'],['unread','inboxUnread','bell'],['personal','inboxPersonal','users'],
  ['groups','inboxGroups','layers'],['channels','inboxChannels','megaphone'],['important','inboxImportant','star'],['archived','inboxArchived','archive']
];
const prOf=k=>prefsMap.get(k)||{};
const isChannelConv=c=>c.convKind==='channel'||V2.chanSet.has(String(c.username||'').slice(2));
const isGroupConv=c=>isG(c.username)&&!isChannelConv(c);
function matchesRule(c,rule){
  switch(rule){
    case 'unread':return (c.unread||0)>0;
    case 'personal':return !isG(c.username);
    case 'groups':return isGroupConv(c);
    case 'channels':return isChannelConv(c);
    case 'important':return !!prOf(c.username).important;
    case 'archived':return !!prOf(c.username).archived;
    default:return false;
  }
}
function paintInboxChips(){
  const wrap=$('inboxChips');if(!wrap)return;
  const chips=[];
  for(const[k,lab,ic] of BUILTIN){
    const b=btn(el('span','row',icon(ic),el('span','',t(lab))),()=>{V2.inbox=k;draw();},'chip'+(V2.inbox===k?' on':''));
    b.title=t(lab);chips.push(b);
  }
  for(const f of V2.folders){
    const ic=I[f.icon]?f.icon:'folder';
    const b=btn(el('span','row',icon(ic),el('span','',f.name)),()=>{V2.inbox='f:'+f.id;draw();},'chip'+(V2.inbox==='f:'+f.id?' on':''));
    b.title=f.name;b.oncontextmenu=ev=>{ev.preventDefault();folderEditor(f)};
    chips.push(b);
  }
  const add=btn(el('span','row',icon('plus'),el('span','',t('newFolder'))),()=>folderEditor(null),'chip ghost');add.title=t('newFolder');
  const mg=btn(icon('sliders'),()=>{V2.stab='folders';go('settings')},'chip ghost');mg.title=t('manageFolders');mg.setAttribute('aria-label',mg.title);
  chips.push(add,mg);
  wrap.replaceChildren(...chips);
}
window.draw=function draw(){
  if(typeof botOpen!=='undefined'&&botOpen){/* keep base behaviour for bot pane */ }
  paintInboxChips();
  const q=($('search')?.value||'').toLowerCase().trim();
  const inbox=V2.inbox||'all';
  const keep=(c,pr)=>{
    if(q)return (c.name+' '+c.username).toLowerCase().includes(q);
    if(inbox==='all')return !pr.archived;
    if(inbox==='archived')return !!pr.archived;
    if(inbox==='unread')return !pr.archived&&(c.unread||0)>0;
    if(inbox==='personal')return !pr.archived&&!isG(c.username);
    if(inbox==='groups')return !pr.archived&&isGroupConv(c);
    if(inbox==='channels')return !pr.archived&&isChannelConv(c);
    if(inbox==='important')return !pr.archived&&!!pr.important;
    if(inbox.startsWith('f:')){
      const f=V2.folders.find(x=>x.id===inbox.slice(2));if(!f)return false;
      return (f.convs||[]).includes(c.username)||matchesRule(c,f.rule);
    }
    return true;
  };
  const items=chats.map(c=>({c,pr:prOf(c.username)})).filter(x=>keep(x.c,x.pr))
    .sort((a,b)=>(!!b.pr.pinned-!!a.pr.pinned)||(new Date(b.c.at||0)-new Date(a.c.at||0)));
  const kids=[];
  /* assistant */
  if(typeof botCfgName==='function'){
    const bName=botCfgName();
    const bMatch=!q||(bName+' '+botCfgTag()+' '+t('bot')+' ai').toLowerCase().includes(q);
    if(bMatch&&(inbox==='all'||inbox==='personal'||!!q)){
      const lastM=talk[talk.length-1];
      const pv=lastM?(botPlain(lastM.content)||(t('file')+': '+(lastM.atts?.[0]?.name||t('botFile')))):botCfgTag();
      const bAva=el('div','av botAv on-dot',icon('bot'));bAva.style.background=botColorBg(botCfg.color);
      kids.push(btn(el('div','row grow',bAva,el('div','grow',el('div','cut',bName),el('div','dim cut',pv)),el('div','col dim',lastM?.at?time(lastM.at):'')),()=>openBot(),'item botItem'+(botOpen?' on':'')));
    }
  }
  /* saved messages */
  if((inbox==='all'||inbox==='personal')&&!q||(q&&(t('saved')+' saved').toLowerCase().includes(q))){
    const sd=drafts.get(SAVED),sbody=el('div','dim cut',sd?(draftText.get(SAVED)||t('draft')):t('savedHint'));sbody.dir='auto';
    const av=el('div','av',icon('bookmark'));
    kids.push(btn(el('div','row grow',av,el('div','grow',el('div','nameRow',el('b','',t('saved'))),sbody)),()=>open(SAVED,t('saved')),'item'+(peer===SAVED?' on':'')));
  }
  /* chats */
  for(const {c,pr} of items){
    const k=c.username,g=isG(k),n=rel.find(r=>r.username===k);
    const preview=drafts.has(k)&&draftText.get(k)?(t('draft')+': '+draftText.get(k)):((c.body&&String(c.body).startsWith('e2e')?t('enc'):c.body)||(c.at?t(c.kind||'image'):''));
    const body=el('div','dim cut',preview);body.dir='auto';
    const nameRow=el('div','nameRow',el('b','',c.name));
    if(pr.pinned)nameRow.append(el('span','pinIc',icon('pin')));
    if(pr.muted)nameRow.append(el('span','pinIc',icon('bellOff')));
    if(pr.important)nameRow.append(el('span','pinIc',icon('star')));
    if(isChannelConv(c))nameRow.append(el('span','tagIc',icon('megaphone'),t('channels')));
    if(drafts.has(k))nameRow.append(el('span','draftTag',t('draft')));
    const right=el('div','col dim',c.at?time(c.at):'',c.unread?el('span','badge',c.unread>99?'99+':c.unread):'');
    const av=avatar(c.name,n?.online&&!g,g?null:k,isChannelConv(c)||g?(c.avatar?k.slice(2):null):null);
    const item=btn(el('div','row grow',av,el('div','grow',nameRow,body),right),()=>open(c.username,c.name),'item'+(k===peer?' on':''));
    item.oncontextmenu=e=>{e.preventDefault();chatMenu(c,e.clientX,e.clientY)};
    let tm;item.onpointerdown=e=>{if(e.pointerType==='mouse')return;tm=setTimeout(()=>chatMenu(c,e.clientX,e.clientY),550)};
    ['pointerup','pointerleave','pointermove','pointercancel'].forEach(ev=>item.addEventListener(ev,()=>clearTimeout(tm)));
    kids.push(item);
  }
  if(!kids.length){
    const msg=q?t('noResults'):(inbox==='archived'?t('noArchived'):(inbox==='all'?t('noChats'):t('noChatsInFolder')));
    $('chats').replaceChildren(el('div','empty',msg));
  }else $('chats').replaceChildren(...kids);
};

window.chatMenu=function chatMenu(c,x,y){
  const k=c.username,pr=prOf(k);
  const mk=(ic,label,fn,cls='')=>btn(el('span','row',icon(ic),el('span','',label)),fn,cls);
  const items=[
    mk('bellOff',t(pr.muted?'unmuteChat':'muteChat'),()=>setPref(k,{muted:!pr.muted})),
    mk('pin',t(pr.pinned?'unpinChat':'pinChat'),()=>setPref(k,{pinned:!pr.pinned})),
    mk('star',t(pr.important?'unmarkImportant':'markImportant'),()=>setPref(k,{important:!pr.important})),
    mk('archive',t(pr.archived?'unarchive':'archive'),()=>setPref(k,{archived:!pr.archived})),
    mk('folderPlus',t('addToFolder'),()=>addToFolderSheet(k)),
    mk('palette',t('chatTheme'),()=>themeSheet(k)),
    ...(!isG(k)&&!isSaved(k)?[mk('clock',t('ttl'),()=>ttlSheet(k))]:[]),
    mk('trash',t('deleteChat'),()=>deleteChatSheet(k))
  ];
  U.openMenu(x,y,items);
};

window.setPref=async function setPref(k,patch){
  try{
    const r=await O.api('/chat/prefs',{conv:k,...patch});
    const cur=prefsMap.get(k)||{conv:k,muted:false,pinned:false,archived:false,important:false,theme:''};
    prefsMap.set(k,{...cur,important:false,...r,conv:k,important:r?.important===true});
    applyChatTheme();draw();await refresh();
  }catch(e){fail(e)}
};

/* ============================================================
   CHAT "..." MENU
============================================================ */
async function safetySheet(who){
  const{key}=await api('/chat/key?with='+who);
  if(!key||!myKey)return toast(t('noKey'));
  sheet('safety',el('h3','',await E2E.code(myKey.pub,key)));
}
U.moreMenu=function moreMenu(e){
  if(e&&e.stopPropagation)e.stopPropagation();
  const who=peer;if(!who)return;
  if(isG(who)){groupInfo().catch(fail);return}
  const pr=prOf(who);
  const mk=(ic,label,fn,cls='')=>btn(el('span','row',icon(ic),el('span','',label)),fn,cls);
  const items=[
    mk(readable()?'shield':'lock',t(readable()?'readableInfo':'safety'),()=>{
      if(readable())sheet('readableInfo',el('div','v2desc',t('readableInfoText')),el('div','v2hint',t('delReadableHint')));
      else safetySheet(who).catch(fail);
    }),
    ...(!isSaved(who)?[mk('clock',t('ttl'),()=>ttlSheet(who))]:[]),
    mk('palette',t('chatTheme'),()=>themeSheet(who)),
    mk('bellOff',t(pr.muted?'unmuteChat':'muteChat'),()=>setPref(who,{muted:!pr.muted})),
    mk('star',t(pr.important?'unmarkImportant':'markImportant'),()=>setPref(who,{important:!pr.important})),
    mk('archive',t(pr.archived?'unarchive':'archive'),()=>setPref(who,{archived:!pr.archived})),
    mk('folderPlus',t('addToFolder'),()=>addToFolderSheet(who)),
    mk('trash',t('deleteChat'),()=>deleteChatSheet(who)),
    ...(!isSaved(who)?[mk('ban',t('block'),async()=>{U.closeMenu();if(!confirm(t('sure')))return;await relate(who,'block');close();toast(t('done'))},'v2btnDanger')]:[])
  ];
  U.openMenu(e?.clientX??innerWidth-40,e?.clientY??80,items);
};

/* ============================================================
   SMART FOLDERS
============================================================ */
async function loadFolders(force){
  if(V2.foldersLoaded&&!force)return V2.folders;
  try{
    const rows=await O.api('/chat/folders');
    V2.folders=Array.isArray(rows)?rows:[];V2.foldersLoaded=true;
  }catch{}
  paintInboxChips();
  if(view==='chats'&&$('app')&&!$('app').hidden&&!botOpen)draw();
  return V2.folders;
}
U.loadFolders=loadFolders;

const RULES=[['custom','ruleCustom','folder'],['unread','ruleUnread','bell'],['personal','rulePersonal','users'],['groups','ruleGroups','layers'],['channels','ruleChannels','megaphone'],['important','ruleImportant','star'],['archived','ruleArchived','archive']];
const FOLDER_ICONS=['folder','star','bookmark','bell','note','shield','megaphone','users','chat','clock','tag','gift','zap','heart'];
Object.assign(T,{
  ic_folder:['مجلد','Folder','Dossier'],ic_star:['نجمة','Star','Étoile'],ic_bookmark:['إشارة مرجعية','Bookmark','Signet'],
  ic_bell:['تنبيه','Bell','Cloche'],ic_note:['ملاحظة','Note','Note'],ic_shield:['درع','Shield','Bouclier'],
  ic_megaphone:['قناة','Channel','Chaîne'],ic_users:['أشخاص','People','Personnes'],ic_chat:['دردشة','Chat','Discussion'],
  ic_clock:['وقت','Time','Temps'],ic_tag:['وسم','Tag','Étiquette'],ic_gift:['هدية','Gift','Cadeau'],
  ic_zap:['سريع','Quick','Rapide'],ic_heart:['مفضّل','Favorite','Favori']
});
const folderIconLabel=ic=>t('ic_'+ic)||ic;

function folderEditor(folder,preselectConv){
  const f=folder||null;
  const name=el('input');name.placeholder=t('folderName');name.maxLength=30;name.dir='auto';name.value=f?.name||'';
  let rule=f?.rule||'custom';
  const seg=el('div','v2seg');
  const iconSel=el('select');
  for(const ic of FOLDER_ICONS){const o=new Option(folderIconLabel(ic),ic);iconSel.add(o)}
  if(f?.icon&&!FOLDER_ICONS.includes(f.icon))iconSel.add(new Option(f.icon,f.icon));
  iconSel.value=f?.icon||'folder';
  const paintRule=()=>seg.replaceChildren(...RULES.map(([v,k,ic])=>{
    const b=btn('',()=>{rule=v;paintRule()},rule===v?'on':'');
    b.append(icon(ic),el('span','',t(k)));b.style.display='inline-flex';b.style.alignItems='center';b.style.gap='5px';
    return b;
  }));
  paintRule();
  const checks=el('div','v2checks');
  const boxes=[];
  const sorted=[...chats].sort((a,b)=>(new Date(b.at||0)-new Date(a.at||0)));
  for(const c of sorted){
    const cb=el('input');cb.type='checkbox';
    cb.checked=!!(f&&(f.convs||[]).includes(c.username))||c.username===preselectConv;
    boxes.push([c.username,cb]);
    checks.append(el('label','v2check',cb,avatar(c.name,false,isG(c.username)?null:c.username,isG(c.username)&&c.avatar?c.username.slice(2):null),el('span','',c.name)));
  }
  if(!sorted.length)checks.append(el('div','dim',t('noChats')));
  const saveBtn=btn(el('span','row',icon('check'),t('save')),async()=>{
    const nm=name.value.trim();
    if(!nm)return toast(t('folderName'));
    const convs=boxes.filter(([,cb])=>cb.checked).map(([u])=>u);
    await O.api('/chat/folders',{...(f?.id?{id:f.id}:{}),name:nm,icon:iconSel.value,rule,convs,position:f?.position});
    dlg.close();toast(t('folderSaved'));await loadFolders(true);
    if(view==='settings'&&!dlg.open){try{render()}catch{}}
  },'primary');
  sheet(f?'editFolder':'newFolder',
    el('label','col',el('span','dim',t('folderName')),name),
    el('div','col',el('span','dim',t('folderIcon')),iconSel),
    el('div','col',el('span','dim',t('folderRule')),seg),
    el('div','v2hint',t('folderHint')),
    el('div','col',el('span','dim',t('folderConvs')),checks),
    el('div','row',...(f?.id?[btn(el('span','row',icon('trash'),t('folderDelete')),async()=>{
      if(!confirm(t('sure')))return;
      await O.api('/chat/folders/delete',{id:f.id});
      dlg.close();
      if(V2.inbox==='f:'+f.id)V2.inbox='all';
      toast(t('done'));await loadFolders(true);
      if(view==='settings'&&!dlg.open){try{render()}catch{}}
    },'v2btnDanger')]:[]),saveBtn));
  dlg.classList.add('v2wide');
}
U.folderEditor=folderEditor;

async function addToFolderSheet(k){
  if(!V2.folders.length){folderEditor(null,k);return}
  const boxes=V2.folders.map(f=>{
    const cb=el('input');cb.type='checkbox';cb.checked=(f.convs||[]).includes(k);
    const row=el('label','v2row',icon(I[f.icon]?f.icon:'folder'),el('div','grow',el('div','v2label',f.name),el('div','v2hint',t((RULES.find(r=>r[0]===f.rule)||RULES[0])[1]))),cb);
    cb.style.width='auto';
    return {f,cb,row};
  });
  const name=chats.find(c=>c.username===k)?.name||k;
  sheet('addToFolder',el('div','v2desc',name),...boxes.map(b=>b.row),
    el('div','row',btn(el('span','row',icon('plus'),t('newFolder')),()=>folderEditor(null,k),'v2btnGhost'),
      btn(el('span','row',icon('check'),t('save')),async()=>{
        const changed=[];
        for(const {f,cb} of boxes){
          const cur=(f.convs||[]).includes(k);
          if(!!cb.checked!==cur){
            const convs=cb.checked?[...(f.convs||[]),k]:[...(f.convs||[])].filter(x=>x!==k);
            changed.push(O.api('/chat/folders',{id:f.id,name:f.name,icon:f.icon,rule:f.rule,convs,position:f.position}));
          }
        }
        await Promise.all(changed);
        dlg.close();toast(t('folderSaved'));await loadFolders(true);
        if(view==='settings'&&!dlg.open){try{render()}catch{}}
      },'primary')));
  dlg.classList.add('v2wide');
}
U.addToFolderSheet=addToFolderSheet;

/* ============================================================
   MEDIA PICK / UPLOAD
============================================================ */
async function sendMediaV2(to,kind,blob,name=''){
  const qs=new URLSearchParams({...target(to),kind,name:name||'',clientId:uuid()});
  const topic=to.startsWith('g:')&&V2.gkind==='group'&&V2.topic?V2.topic:undefined;
  if(topic)qs.set('topic',topic);
  await upload('/chat/upload?'+qs.toString(),blob);
  await refresh();
}
U.sendMediaV2=sendMediaV2;

U.handlePick=async function handlePick(files){
  const to=peer;if(!to)return;
  if(V2.ro)return toast(t('channelReadOnly'));
  const arr=[...files];if(!arr.length)return;
  const images=arr.filter(f=>String(f.type).startsWith('image/'));
  if(images.length&&images.length===arr.length){
    const blobs=[];for(const f of images.slice(0,6))blobs.push(await jpeg(f));
    const grid=el('div','');grid.style.cssText='display:flex;flex-wrap:wrap;gap:6px;justify-content:center';
    blobs.forEach(b=>{const i=el('img');i.src=URL.createObjectURL(b);i.style.cssText='width:84px;height:84px;object-fit:cover;border-radius:12px';grid.append(i)});
    const wrap=el('div','col',grid,el('div','dim',blobs.length+' × '+t('photo')));
    sheet('photo',wrap,btn(el('span','row',icon('image'),t('send')),async()=>{
      dlg.close();for(const b of blobs)await sendMediaV2(to,'image',b);await refresh();
    },'primary'));
    if(blobs.length===1&&!isG(to)&&!isSaved(to)){
      dlg.firstChild?.append(btn(el('span','row',icon('eyeOff'),t('asOnce')),async()=>{
        dlg.close();await sendMediaV2(to,'once',blobs[0]);
      }),el('div','dim',t('onceNote')));
    }
    return;
  }
  if(arr.length===1&&(String(arr[0].type).startsWith('video/')||/\.(mp4|webm|mov|m4v)$/i.test(arr[0].name||''))){
    const f=arr[0];
    if(f.size>25*1024*1024)return toast(t('statusVideoTooBig'));
    const url=URL.createObjectURL(f);
    const v=el('video','v2vid');v.controls=true;v.playsInline=true;v.preload='metadata';v.src=url;v.style.maxHeight='50vh';v.style.margin='auto';
    sheet('video',v,btn(el('span','row',icon('send2'),t('send')),async()=>{
      dlg.close();await sendMediaV2(to,'video',f,f.name||'video.mp4');URL.revokeObjectURL(url);
    },'primary'));
    return;
  }
  const list=el('div','col');
  for(const f of arr)list.append(el('div','row',icon('file'),el('span','grow cut',f.name),el('span','dim',Math.max(1,Math.ceil((f.size||0)/1024))+' KB')));
  sheet('file',list,btn(el('span','row',icon('send2'),t('send')),async()=>{
    dlg.close();for(const f of arr)await sendMediaV2(to,'file',f,f.name);await refresh();
  },'primary'));
};

/* ============================================================
   VOICE RECORDER (custom bar, pause/resume, preview)
============================================================ */
window.record=async function record(){
  if(V2.rec){try{V2.rec.stop(true)}catch{};return}
  const to=peer;if(!to)return;
  if(V2.ro)return toast(t('channelReadOnly'));
  let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{return toast(t('noMic'))}
  if(!window.MediaRecorder){try{stream.getTracks().forEach(x=>x.stop())}catch{};return toast(t('error'))}
  let mime='';
  for(const m of ['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus']){
    try{if(MediaRecorder.isTypeSupported(m)){mime=m;break}}catch{}
  }
  let rec;try{rec=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream)}
  catch(e){try{stream.getTracks().forEach(x=>x.stop())}catch{};return fail(e)}
  const foot=$('foot');if(!foot)return;
  const bar=el('div');bar.id='recBar';
  const cancel=el('button','recCancelBtn');cancel.type='button';cancel.append(icon('trash'));cancel.title=t('recCancel');cancel.setAttribute('aria-label',cancel.title);
  const dot=el('span','recDot');
  const wave=el('div','recWave');
  for(let i=0;i<14;i++){const b=el('i');b.style.animationDelay=(-(i*0.13)).toFixed(2)+'s';b.style.animationDuration=(0.7+(i%5)*0.11).toFixed(2)+'s';wave.append(b)}
  const timeEl=el('span','recTime','0:00');
  const pauseBtn=el('button');pauseBtn.type='button';pauseBtn.append(icon('pause'));pauseBtn.title=t('recPause');pauseBtn.setAttribute('aria-label',pauseBtn.title);
  const sendBtn=el('button','recSendBtn');sendBtn.type='button';sendBtn.append(icon('check'));sendBtn.title=t('recSend');sendBtn.setAttribute('aria-label',sendBtn.title);
  bar.append(cancel,dot,wave,timeEl,pauseBtn,sendBtn);
  foot.before(bar);
  $('mic')?.classList.add('on-btn');
  const st={to,rec,stream,chunks:[],startAt:Date.now(),acc:0,paused:false,timer:null,limit:null};
  const paintTime=()=>{const ms=st.acc+(st.paused?0:Date.now()-st.startAt);const s=Math.max(0,Math.floor(ms/1000));timeEl.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
  const stop=(send=true)=>{
    if(V2.rec!==st)return;
    clearInterval(st.timer);clearTimeout(st.limit);
    V2.rec=null;
    bar.remove();$('mic')?.classList.remove('on-btn');
    try{if(rec.state!=='inactive')rec.stop()}catch{}
    try{stream.getTracks().forEach(x=>x.stop())}catch{}
    const blob=new Blob(st.chunks,{type:rec.mimeType||mime||'audio/webm'});
    if(!send)return;
    if(blob.size<600)return toast(t('recTooShort'));
    const ext=/mp4/.test(blob.type)?'m4a':(/ogg/.test(blob.type)?'ogg':'webm');
    const fname='voice.'+ext,url=URL.createObjectURL(blob);
    const a=el('audio');a.controls=true;a.src=url;a.style.width='100%';
    sheet('voice',el('div','dim',t('voicePreview')),a,btn(el('span','row',icon('send2'),t('send')),async()=>{
      dlg.close();await sendMediaV2(st.to,'voice',blob,fname);
    },'primary'));
    dlg.addEventListener('close',()=>{try{a.pause()}catch{};try{URL.revokeObjectURL(url)}catch{}},{once:true});
  };
  rec.ondataavailable=e=>{if(e.data&&e.data.size)st.chunks.push(e.data)};
  rec.onstart=()=>{st.startAt=Date.now()};
  cancel.onclick=()=>stop(false);
  sendBtn.onclick=()=>stop(true);
  pauseBtn.onclick=()=>{
    if(rec.state==='recording'){
      st.acc+=Date.now()-st.startAt;try{rec.pause()}catch{}
      st.paused=true;bar.classList.add('paused');pauseBtn.replaceChildren(icon('play'));pauseBtn.title=t('recResume');pauseBtn.setAttribute('aria-label',pauseBtn.title);
    }else if(rec.state==='paused'){
      try{rec.resume()}catch{}
      st.startAt=Date.now();st.paused=false;bar.classList.remove('paused');pauseBtn.replaceChildren(icon('pause'));pauseBtn.title=t('recPause');pauseBtn.setAttribute('aria-label',pauseBtn.title);
    }
  };
  st.timer=setInterval(paintTime,200);
  st.limit=setTimeout(()=>stop(true),300000);
  st.stop=stop;
  V2.rec=st;
  try{rec.start(250)}catch(e){stop(false);return fail(e)}
  toast(t('recording'));
};

/* ============================================================
   GROUPS & CHANNELS MANAGEMENT
============================================================ */
async function channelManage(g0){
  const id=g0.id||String(peer||'').slice(2);
  let g;try{g=await O.api('/chat/channel?id='+id)}catch(e){return fail(e)}
  const reload=async()=>{await loadChannels(true);await refresh();await channelManage({id})};
  const head=el('div','v2big',avatar(g.title,false,null,g.avatar?id:null),
    el('div','grow',el('div','idName',g.title),el('div','idHandle','@'+(g.handle||'')),
      el('div','row',el('span','v2badge'+(g.isPublic?'':' warn'),g.isPublic?t('channelPublicTag'):t('channelPrivate')),
        ...(g.approval?[el('span','v2badge warn',t('approvalTag'))]:[]),el('span','v2badge ok',t('adminR')))));
  const stats=el('div','statsGrid',
    el('div','statBox',el('b','',String(g.followers??0)),el('span','',t('followers'))),
    el('div','statBox',el('b','',String(g.posts??0)),el('span','',t('posts'))),
    el('div','statBox',el('b','',String(g.views??0)),el('span','',t('views'))));
  const title=el('input');title.value=g.title||'';title.maxLength=60;title.dir='auto';
  const handle=el('input');handle.value=g.handle||'';handle.maxLength=24;handle.dir='ltr';
  const desc=el('textarea');desc.rows=2;desc.maxLength=300;desc.value=g.description||'';desc.dir='auto';
  let isPublic=!!g.isPublic,approval=!!g.approval;
  const sw=(on,fn)=>{
    const b=el('button','v2switch'+(on?' on':''));b.type='button';b.setAttribute('role','switch');b.setAttribute('aria-checked',String(on));
    b.onclick=()=>fn(b);return b;
  };
  const swPub=sw(isPublic,b=>{isPublic=!isPublic;b.classList.toggle('on',isPublic);b.setAttribute('aria-checked',String(isPublic))});
  const swApp=sw(approval,b=>{approval=!approval;b.classList.toggle('on',approval);b.setAttribute('aria-checked',String(approval))});
  const editCard=el('div','v2card col',el('div','v2cardTitle',icon('edit'),el('span','',t('editChannel'))),
    el('label','col',el('span','dim',t('channelName')),title),
    el('label','col',el('span','dim',t('channelHandle')),handle),
    el('label','col',el('span','dim',t('channelDesc')),desc),
    el('div','v2row',el('div','grow',el('div','v2label',t('channelPublic'))),swPub),
    el('div','v2row',el('div','grow',el('div','v2label',t('channelApproval'))),swApp),
    btn(el('span','row',icon('check'),t('saveChanges')),async()=>{
      await O.api('/chat/channel',{id,action:'update',title:title.value.trim(),handle:handle.value.trim(),description:desc.value.trim(),isPublic,approval});
      toast(t('done'));await reload();
    },'primary'));
  const extra=[];
  if(g.invite){
    const link=location.origin+'/join/'+g.invite;
    const inp=el('input');inp.readOnly=true;inp.value=link;inp.dir='ltr';inp.onfocus=()=>inp.select();
    const share=async()=>{try{if(navigator.share)await navigator.share({title:g.title,url:link});else{await navigator.clipboard.writeText(link);toast(t('copied'))}}catch{}};
    extra.push(el('div','v2card col',el('div','v2cardTitle',icon('link'),el('span','',t('channelInvite'))),inp,el('div','row',
      btn(el('span','row',icon('copy'),t('copyLink')),()=>navigator.clipboard.writeText(link).then(()=>toast(t('copied'))).catch(()=>{}),'v2btnGhost'),
      btn(el('span','row',icon('share'),t('share')),share,'v2btnGhost'))));
  }
  if(g.admin){
    const reqs=g.joinRequests||[];
    const rows=reqs.map(r=>el('div','v2row',avatar(r.name,false,r.username),el('div','grow',el('div','v2label',r.name||r.username),el('div','v2hint','@'+r.username)),
      btn(el('span','row',icon('check'),t('approve')),async()=>{await O.api('/chat/channel',{id,action:'approve',username:r.username});toast(t('done'));await reload()},'primary'),
      btn(el('span','row',icon('x'),t('deny')),async()=>{await O.api('/chat/channel',{id,action:'deny',username:r.username});toast(t('done'));await reload()},'v2btnGhost')));
    extra.push(el('div','v2card col',el('div','v2cardTitle',icon('userPlus'),el('span','',t('joinRequests')+(reqs.length?' ('+reqs.length+')':''))),...(rows.length?rows:[el('div','v2empty',t('noJoinRequests'))])));
  }
  const tools=el('div','v2toolRow');
  const mk=(ic,label,fn,cls='v2btnGhost')=>btn(el('span','row',icon(ic),el('span','',label)),fn,cls);
  tools.append(
    mk('poll',t('poll'),()=>{dlg.close();featureCompose('poll')}),
    mk('palette',t('chatTheme'),()=>themeSheet(peer)),
    mk('trash',t('deleteChat'),()=>{dlg.close();deleteChatSheet(peer)},'v2btnDanger'),
    mk('logOut',t('leave'),async()=>{if(!confirm(t('sure')))return;await O.api('/chat/group',{group:id,action:'leave'});dlg.close();close();await refresh();await loadChannels(true);toast(t('done'))},'v2btnDanger'));
  sheet('channelSettings',head,stats,tools,...extra,editCard);
  dlg.classList.add('v2wide');
}
U.channelManage=channelManage;

window.groupInfo=async function groupInfo(){
  if(!isG(peer))return;
  const group=peer.slice(2);
  let g;try{g=await O.api('/chat/group?id='+group)}catch(e){return fail(e)}
  if(g.kind==='channel')return channelManage(g);
  const gname=chats.find(c=>c.username===peer)?.name||$('peer').textContent||g.title||'';
  const act=async(action,extra)=>{
    await O.api('/chat/group',{group,action,...extra});
    if(action==='leave'){dlg.close();close();await refresh();toast(t('done'))}
    else{await refresh();await groupInfo()}
  };
  const head=el('div','v2big',avatar(gname,false,null,g.avatar?group:null),
    el('div','grow',el('div','idName',gname),el('div','dim',t('members')+' ('+g.members.length+')')),
    ...(g.admin?[btn(el('span','row',icon('image'),t('groupAvatar')),()=>chooseGroupAvatar(group),'v2btnGhost')]:[]));
  const mk=(ic,label,fn,cls='v2btnGhost')=>btn(el('span','row',icon(ic),el('span','',label)),fn,cls);
  const tools=el('div','v2toolRow');
  tools.append(
    mk('poll',t('poll'),()=>{dlg.close();featureCompose('poll')}),
    mk('palette',t('chatTheme'),()=>themeSheet(peer)),
    mk('clock',t('ttl')+(g.ttl?' ✓':''),()=>ttlSheet(peer)),
    mk('sparkles',t('summaryAI'),()=>{if(typeof groupSummary==='function')groupSummary()},'v2btnGhost'),
    mk('trash',t('deleteChat'),()=>{dlg.close();deleteChatSheet(peer)},'v2btnDanger'));
  const extra=[];
  if(g.admin){
    try{
      const inv=await O.api('/chat/group/invite',{group});
      const link=location.origin+inv.url;
      const inp=el('input');inp.readOnly=true;inp.value=link;inp.dir='ltr';inp.onfocus=()=>inp.select();
      const share=async()=>{try{if(navigator.share)await navigator.share({title:gname,url:link});else{await navigator.clipboard.writeText(link);toast(t('copied'))}}catch{}};
      extra.push(el('div','v2card col',el('div','v2cardTitle',icon('link'),el('span','',t('invite'))),inp,el('div','row',
        btn(el('span','row',icon('copy'),t('copyLink')),()=>navigator.clipboard.writeText(link).then(()=>toast(t('copied'))).catch(()=>{}),'v2btnGhost'),
        btn(el('span','row',icon('share'),t('share')),share,'v2btnGhost'),
        btn(el('span','row',icon('rotate'),t('refresh')),async()=>{if(!confirm(t('sure')))return;await O.api('/chat/group/invite',{group,rotate:true});await groupInfo()},'v2btnGhost'))));
    }catch{}
    try{
      const reqs=await O.api('/chat/join-requests?group='+group);
      if(Array.isArray(reqs)&&reqs.length){
        const rows=reqs.map(r=>el('div','v2row',avatar(r.name,false,r.username),el('div','grow',el('div','v2label',r.name||r.username),el('div','v2hint','@'+r.username)),
          btn(el('span','row',icon('check'),t('approve')),async()=>{await O.api('/chat/join-requests',{group,username:r.username,approve:true});toast(t('done'));await refresh();await groupInfo()},'primary'),
          btn(el('span','row',icon('x'),t('deny')),async()=>{await O.api('/chat/join-requests',{group,username:r.username,approve:false});toast(t('done'));await refresh();await groupInfo()},'v2btnGhost')));
        extra.push(el('div','v2card col',el('div','v2cardTitle',icon('userPlus'),el('span','',t('joinRequests')+' ('+reqs.length+')')),...rows));
      }
    }catch{}
  }
  const have=new Set(g.members.map(m=>m.username));
  const memberRows=g.members.map(m=>el('div','v2row',avatar(m.name,false,m.username),
    el('div','grow',el('div','v2label',(m.name||m.username)+(m.username===me.username?' ('+t('you')+')':'')),
      el('div','v2hint','@'+m.username+(m.admin?' · '+t('adminR'):''))),
    ...(g.admin&&m.username!==me.username?[
      ...(m.admin?[]:[btn(el('span','row',icon('shield'),t('makeA')),()=>act('admin',{username:m.username}),'v2btnGhost')]),
      btn(icon('trash'),()=>{if(confirm(t('sure')))return act('remove',{username:m.username})},'v2btnGhost')
    ]:[])));
  if(!memberRows.length)memberRows.push(el('div','v2empty',t('none')));
  const cand=rel.filter(r=>r.state==='friend'&&!have.has(r.username));
  const addRows=cand.map(r=>el('div','v2row',avatar(r.name,false,r.username),el('div','grow',el('div','v2label',r.name),el('div','v2hint','@'+r.username)),
    btn(el('span','row',icon('plus'),t('addM')),()=>act('add',{username:r.username}),'v2btnGhost')));
  const renameInp=el('input');renameInp.value=gname;renameInp.maxLength=50;renameInp.dir='auto';
  const renameCard=el('div','v2card col',el('div','v2cardTitle',icon('edit'),el('span','',t('gname'))),
    el('div','row',renameInp,btn(t('save'),()=>{const v=renameInp.value.trim();if(!v)return;return act('rename',{title:v})},'primary')));
  sheet('members',head,tools,...extra,
    el('div','v2card col',el('div','v2cardTitle',icon('users'),el('span','',t('members')+' ('+g.members.length+')')),...memberRows),
    ...(g.admin&&cand.length?[el('div','v2card col',el('div','v2cardTitle',icon('userPlus'),el('span','',t('addM'))),...addRows)]:[]),
    ...(g.admin?[renameCard]:[]),
    btn(el('span','row',icon('logOut'),t('leave')),()=>{if(confirm(t('sure')))return act('leave')},'v2btnDanger'));
  dlg.classList.add('v2wide');
};

/* ============================================================
   JOIN FLOW (invite links + pending approval)
============================================================ */
window.joinFlow=async function joinFlow(){
  if(!joinToken)return;
  const token=joinToken;joinToken=null;
  const home=()=>{try{window.history?.replaceState?.call(window.history,null,'','/app')}catch{}};
  try{
    const info=await O.api('/chat/invite?token='+encodeURIComponent(token));
    home();
    if(info.joined){await refresh();await open('g:'+info.id,info.name);return}
    const av=el('div','av',icon('users'));
    sheet('joinGroup',el('div','v2big',av,el('div','grow',el('b','',info.name),el('div','dim',(info.members||0)+' · '+t('members')))),
      btn(el('span','row',icon('userPlus'),t('join')),async()=>{
        const r=await O.api('/chat/join',{token});
        dlg.close();
        if(r.pending){toast(t('joinRequested'));await refresh();return}
        await refresh();await open('g:'+r.id,r.title);
      },'primary'));
  }catch(e){home();fail(e)}
};

/* ============================================================
   STATUS / MOMENTS COMPOSE
============================================================ */
window.statusCompose=function statusCompose(){
  let bg='a',aud='friends',kind='text',blob=null;
  const only=new Set();
  const text=el('textarea');text.rows=2;text.maxLength=300;text.placeholder=t('statusText');text.dir='auto';
  const preview=el('div','col');
  const bgRow=el('div','row');
  const bgWrap=el('div','col',el('span','dim',t('statusBg')),bgRow);
  ['a','b','c','d','e','f'].forEach(k=>{
    const b=btn('',()=>{bg=k;[...bgRow.children].forEach(x=>x.classList.remove('primary'));b.classList.add('primary')},'swatch sb-'+k);
    b.title=t('statusBg');b.setAttribute('aria-label',t('statusBg')+' '+k);
    if(k==='a')b.classList.add('primary');
    bgRow.append(b);
  });
  const audSeg=el('div','v2seg');
  const AUD=[['friends','statusFriends','users'],['close','statusClose','star'],['selected','statusSelected','userCheck']];
  const onlyBox=el('div','v2checks');
  const paintAud=()=>{
    audSeg.replaceChildren(...AUD.map(([v,k,ic])=>{
      const b=btn('',()=>{aud=v;paintAud()},aud===v?'on':'');
      b.append(icon(ic),el('span','',t(k)));b.style.display='inline-flex';b.style.alignItems='center';b.style.gap='5px';
      return b;
    }));
    onlyBox.hidden=aud!=='selected';
  };
  const frs=rel.filter(r=>r.state==='friend');
  if(!frs.length)onlyBox.append(el('div','dim',t('none')));
  for(const r of frs){
    const c=el('input');c.type='checkbox';c.checked=only.has(r.username);
    c.onchange=()=>{if(c.checked)only.add(r.username);else only.delete(r.username)};
    onlyBox.append(el('label','v2check',c,avatar(r.name,false,r.username),el('span','',r.name||r.username)));
  }
  const file=el('input');file.type='file';file.accept='image/jpeg,image/png,image/webp';file.hidden=true;
  const vfile=el('input');vfile.type='file';vfile.accept='video/mp4,video/webm,video/quicktime';vfile.hidden=true;
  const durSel=el('select');
  for(const s of [3,5,7,10,15,20,30])durSel.add(new Option(s+' '+t('statusSec'),String(s)));
  durSel.value='7';
  const durWrap=el('label','col',el('span','dim',t('statusDuration')),durSel);durWrap.hidden=true;
  const paintPreview=()=>{
    preview.replaceChildren();
    durWrap.hidden=!blob;
    bgWrap.hidden=!!blob;
    if(!blob)return;
    const url=URL.createObjectURL(blob);
    if(kind==='video'){
      const v=el('video','v2vid');v.src=url;v.controls=true;v.playsInline=true;v.muted=true;v.style.maxHeight='30vh';v.style.margin='auto';preview.append(v);
    }else{
      const im=el('img');im.src=url;im.style.cssText='max-width:100%;max-height:30vh;border-radius:16px;margin:auto';im.onload=()=>{try{URL.revokeObjectURL(url)}catch{}};preview.append(im);
    }
    preview.append(btn(el('span','row',icon('x'),t('statusRemoveMedia')),()=>{blob=null;kind='text';durSel.value='7';paintPreview()},'v2btnGhost'));
  };
  file.onchange=async()=>{
    const f=file.files[0];file.value='';if(!f)return;
    try{blob=await jpeg(f);kind='image';durSel.value='7';paintPreview()}catch(e){fail(e)}
  };
  vfile.onchange=()=>{
    const f=vfile.files[0];vfile.value='';if(!f)return;
    if(f.size>25*1024*1024){toast(t('statusVideoTooBig'));return}
    blob=f;kind='video';durSel.value='15';paintPreview();
  };
  sheet('newStatus',
    el('label','col',el('span','dim',t('statusText')),text),bgWrap,
    el('div','row',btn(el('span','row',icon('image'),t('statusAddPhoto')),()=>file.click(),'v2btnGhost'),
      btn(el('span','row',icon('film'),t('statusAddVideo')),()=>vfile.click(),'v2btnGhost')),
    file,vfile,preview,
    el('div','col',el('span','dim',t('statusAud')),audSeg),onlyBox,durWrap,
    el('div','v2hint',t('statusMediaHint')),el('div','dim',t('statusNote')),
    btn(el('span','row',icon('star'),t('closeFriends')),()=>closeFriendsSheet().catch(fail),'v2btnGhost'),
    btn(el('span','row',icon('upload'),t('statusPublish')),async()=>{
      const v=text.value.trim();
      if(!v&&!blob)return toast(t('featureFull'));
      if(aud==='selected'&&!only.size)return toast(t('statusSelectedPick'));
      let media=null,realKind='text',duration=0;
      if(blob){
        const up=await upload('/chat/status/upload?kind='+(kind==='video'?'video':'image'),blob);
        media=up?.id;if(!media)throw new Error('error');
        realKind=kind==='video'?'video':'image';
        duration=Number(durSel.value)||7;
      }
      const payload={text:v,bg,audience:aud,media,kind:realKind,duration};
      if(aud==='selected')payload.only=[...only];
      await O.api('/chat/status',payload);
      dlg.close();toast(t('done'));await loadStatuses();
    },'primary'));
  dlg.classList.add('v2wide');
  paintAud();
  paintPreview();
  setTimeout(()=>text.focus(),60);
};

/* ============================================================
   STATUS VIEWER (text / image / video, duration, audience, replies)
============================================================ */
window.openViewer=function openViewer(data,idx){
  const groups=data.mine?[{mine:true,owner:{name:me.name||me.username,username:me.username},items:data.items||[]}]:data.groups||[];
  if(!groups.length)return;
  let gi=Math.max(0,Math.min(data.mine?0:(data.gi||0),groups.length-1));
  let ii=Math.max(0,Math.min(idx||0,groups[gi].items.length-1));
  document.getElementById('stView')?.remove();
  const root=el('div');root.id='stView';
  const stage=el('div','stStage'),bg=el('div','stBg'),media=el('div','stMedia'),prog=el('div','stProg'),head=el('div','stHead'),foot=el('div','stFoot'),viewers=el('div','stViewers');
  viewers.hidden=true;
  stage.append(bg,media,prog,head,viewers,foot);root.append(stage);document.body.append(root);
  let closed=false,paused=false,elapsed=0,startAt=0,dur=5000,raf=0,seg=null,holdTimer=0,press=null,curVideo=null;
  const clearRaf=()=>{if(raf){cancelAnimationFrame(raf);raf=0}};
  const stopVideo=()=>{if(curVideo){try{curVideo.pause()}catch{};curVideo=null}};
  const shut=()=>{
    if(closed)return;closed=true;clearRaf();clearTimeout(holdTimer);stopVideo();removeEventListener('keydown',keyEv,true);
    root.remove();loadStatuses().catch(()=>{});
  };
  const next=()=>{
    if(closed)return;const g=groups[gi];
    if(ii<g.items.length-1){ii++;paint()}
    else if(gi<groups.length-1){gi++;ii=0;paint()}
    else shut();
  };
  const prev=()=>{
    if(closed)return;
    if(ii>0){ii--;paint()}
    else if(gi>0){gi--;ii=groups[gi].items.length-1;paint()}
    else paint();
  };
  const pause=()=>{
    if(paused||closed)return;paused=true;
    if(raf){elapsed+=performance.now()-startAt;clearRaf()}
    try{curVideo?.pause()}catch{}
  };
  const resume=()=>{
    if(!paused||closed)return;paused=false;startAt=performance.now();
    if(curVideo){try{const pr=curVideo.play();pr?.catch?.(()=>{})}catch{}}
    if(!raf)raf=requestAnimationFrame(tick);
  };
  const tick=()=>{
    raf=0;if(closed||!seg)return;
    const w=Math.min(1,((paused?0:performance.now()-startAt)+elapsed)/dur);
    seg.style.width=(w*100)+'%';
    if(w>=1){seg=null;if(curVideo){/* video onended drives next */}else next()}
    else raf=requestAnimationFrame(tick);
  };
  const paint=()=>{
    if(closed)return;const g=groups[gi],it=g.items[ii];if(!it)return shut();
    clearRaf();paused=false;elapsed=0;seg=null;root.classList.remove('paused');
    stopVideo();
    const mine=!!g.mine;
    viewers.hidden=true;viewers.replaceChildren();
    prog.replaceChildren();
    g.items.forEach((_,j)=>{const b=el('b');const i=el('i',j<ii?'done':'');i.append(b);prog.append(i);if(j===ii)seg=b});
    const ow=g.owner||{};
    const nm=ow.name||ow.username||'',un=ow.username||'';
    const isVid=it.kind==='video';
    bg.style.background=it.media?'#0b1224':(ST_BG[it.bg]||ST_BG.a);
    bg.replaceChildren();
    if(it.media&&!isVid){const bi=el('img');bi.src='/media/status/'+it.id;bi.alt='';bi.onerror=()=>bi.remove();bg.append(bi)}
    media.replaceChildren();
    if(isVid){
      const v=el('video','stImg v2stVid');v.src='/media/status/'+it.id;v.autoplay=true;v.playsInline=true;v.setAttribute('playsinline','');
      v.onended=()=>{if(!closed&&!paused)next()};
      v.onerror=()=>{};
      media.append(v);curVideo=v;
      try{const pr=v.play();if(pr?.catch)pr.catch(()=>{try{v.muted=true;const p2=v.play();p2?.catch?.(()=>{})}catch{}})}catch{}
    }else if(it.media){
      const im=el('img','stImg');im.src='/media/status/'+it.id;im.alt='';im.onerror=()=>im.remove();media.append(im);
    }
    if(it.text){const tx=el('div','stText',it.text);tx.dir='auto';media.append(tx)}
    const when=time(it.at);
    const badge=mine&&it.audience==='close'?' · '+t('statusClose'):(mine&&it.audience==='selected'?' · '+t('statusSelected'):'');
    const kindIco=isVid?(icon('film')):(it.media?icon('image'):null);
    const hRow=el('div','grow',el('b','',nm||un),el('div','stWhen',when+badge));
    head.replaceChildren(avatar(nm,false,un),hRow);
    if(kindIco){const bd=el('span','stBadge',kindIco,isVid?t('statusVideo'):t('statusPhoto'));head.insertBefore(bd,head.lastChild)}
    head.append(btn(icon('x'),shut,'tool'));
    foot.replaceChildren();
    if(mine){
      const vBtn=btn(el('span','row',icon('eye'),String(it.viewers?.length||0)),()=>{viewers.hidden=!viewers.hidden;if(!viewers.hidden)paintViewers(it,g)});
      vBtn.classList.add('stBtn');
      const delBtn=btn(el('span','row',icon('trash'),t('statusDelete')),async()=>{if(!confirm(t('sure')))return;try{await O.api('/chat/status/delete',{id:it.id});shut()}catch(e){fail(e)}});
      delBtn.classList.add('stBtn');
      foot.append(vBtn,el('span','grow'),delBtn);
    }else{
      const inp=el('input','stReply');inp.placeholder=t('stReplyPh');inp.maxLength=1000;inp.dir='auto';inp.setAttribute('aria-label',t('stReplyPh'));
      inp.onfocus=()=>pause();inp.onblur=()=>resume();
      const send=async()=>{
        const v=inp.value.trim();if(!v||!it.id)return;
        inp.value='';inp.blur();
        try{await O.api('/chat/status/reply',{id:it.id,text:v.slice(0,1000)});toast(t('stReplySent'));refresh().catch(()=>{})}catch(e){fail(e)}
      };
      inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();send().catch(fail)}};
      const sb=el('button','stBtn primary stSend');sb.type='button';sb.append(icon('send'));sb.title=t('send');sb.setAttribute('aria-label',t('send'));sb.onclick=()=>send().catch(fail);
      foot.append(inp,sb);
      if(!it.seen){it.seen=true;O.api('/chat/status/view',{id:it.id}).catch(()=>{})}
    }
    dur=Number(it.duration)>0?Number(it.duration)*1000:(isVid?15000:(it.media?ST_DUR.media:ST_DUR.text));
    elapsed=0;if(seg)seg.style.width='0%';startAt=performance.now();
    if(!raf)raf=requestAnimationFrame(tick);
  };
  const paintViewers=(it,g)=>{
    const ids=it.viewers||[];
    viewers.replaceChildren(el('div','stVHead',el('span','',t('stViewers')+' ('+ids.length+')'),btn(icon('x'),()=>{viewers.hidden=true},'tool')));
    if(!ids.length){viewers.append(el('div','dim',t('stNoViewers')));return}
    ids.forEach(u=>{const nm=rel.find(r=>r.username===u)?.name||u;viewers.append(el('div','stVRow',avatar(nm,false,u),el('div','grow',el('b','',nm),el('div','dim','@'+u))))});
  };
  const tapZone=e=>{
    const r=stage.getBoundingClientRect();
    if(e.clientX-r.left<r.width/2)prev();else next();
  };
  root.addEventListener('pointerdown',e=>{
    if(e.target.closest('button,input,a,.stViewers'))return;
    press={x:e.clientX,y:e.clientY,t:performance.now(),moved:false,held:false};
    clearTimeout(holdTimer);
    holdTimer=setTimeout(()=>{if(press&&!press.moved){press.held=true;pause()}},180);
  });
  root.addEventListener('pointermove',e=>{
    if(!press||press.moved)return;
    if(Math.abs(e.clientX-press.x)>10||Math.abs(e.clientY-press.y)>10){press.moved=true;clearTimeout(holdTimer);if(press.held){press.held=false;resume()}}
  });
  root.addEventListener('pointerup',e=>{
    if(!press)return;clearTimeout(holdTimer);const p=press;press=null;
    if(p.held){resume();return}
    if(e.target.closest('button,input,a,.stViewers'))return;
    if(p.moved){
      const dx=e.clientX-p.x,dy=e.clientY-p.y;
      if(Math.abs(dy)>70&&Math.abs(dy)>Math.abs(dx)*1.2){if(dy>0)shut();return}
      if(dx<-60){next();return}
      if(dx>60){prev();return}
      return;
    }
    if(performance.now()-p.t>420)return;
    tapZone(e);
  });
  root.addEventListener('pointercancel',()=>{if(press){clearTimeout(holdTimer);if(press.held)resume();press=null}});
  root.addEventListener('contextmenu',e=>e.preventDefault());
  const keyEv=e=>{
    if(closed||dlg.open)return;
    if(e.key==='Escape'){e.preventDefault();shut();return}
    if(e.target.closest?.('input,textarea'))return;
    if(e.key==='ArrowRight'){e.preventDefault();next()}
    else if(e.key==='ArrowLeft'){e.preventDefault();prev()}
    else if(e.key===' '){e.preventDefault();if(paused)resume();else pause()}
  };
  addEventListener('keydown',keyEv,true);
  paint();
};

/* ============================================================
   CLOSE FRIENDS
============================================================ */
window.closeFriendsSheet=async function closeFriendsSheet(){
  let friendsList,cl;
  try{[friendsList,cl]=await Promise.all([O.api('/chat/friends'),O.api('/chat/close')])}catch(e){return fail(e)}
  const set=new Set(cl.list||[]);
  const rows=friendsList.filter(r=>r.state==='friend').map(f=>{
    const on=set.has(f.username);
    const sw=el('button','v2switch'+(on?' on':''));sw.type='button';sw.setAttribute('role','switch');sw.setAttribute('aria-checked',String(on));
    sw.onclick=async()=>{try{await O.api('/chat/close',{username:f.username,on:!on});await closeFriendsSheet()}catch(e){fail(e)}};
    return el('div','v2row',avatar(f.name,false,f.username),el('div','grow',el('div','v2label',f.name||f.username),el('div','v2hint','@'+f.username)),sw);
  });
  sheet('closeFriends',el('div','v2desc',t('closeHint')),...(rows.length?rows:[el('div','v2empty',t('none'))]));
  dlg.classList.add('v2wide');
};

/* stubs referenced by later parts */
let loadChannels=async()=>null;
U.setLoadChannels=fn=>{loadChannels=fn};
U.loadChannels=(...a)=>loadChannels(...a);
})();


/* ==================== 04_pages.js ==================== */
/* Chatly v2 — pages: People, Vault, Channels, Settings, navigation, Chatly ID deep link */
(()=>{
'use strict';
const {O,V2,v2Apply,v2Save,saveLocalS,readable,quietNow}=window.__v2i;
const U=window.__v2u=window.__v2u||{};
Object.assign(T,{
  editFolder:['تعديل المجلد','Edit folder','Modifier le dossier'],
  accounts:['الحسابات على هذا الجهاز','Accounts on this device','Comptes sur cet appareil'],
  approve:['قبول','Approve','Approuver'],deny:['رفض','Deny','Refuser'],requested:['طلب معلّق','Requested','Demande envoyée'],
  openChat:['فتح','Open','Ouvrir'],copyCode:['نسخ','Copy','Copier'],
  setPhone:['تغيير الرقم','Change number','Changer le numéro'],refresh:['تحديث','Refresh','Actualiser'],
  you:['أنت','You','Vous']
});
if(!I.user)I.user='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8';
if(!I.heart)I.heart='M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6C19 16.5 12 21 12 21z';

/* ---------------- shared UI helpers ---------------- */
const cl=(...a)=>{const out=[];(function f(x){if(x==null||x===false||x===true||x==='')return;if(Array.isArray(x)){x.forEach(f);return}out.push(x)})(a);return out};
const card=(title,ic,...kids)=>{const c=el('div','v2card col');if(title){const h=el('div','v2cardTitle');if(ic)h.append(icon(ic));const s=el('span','grow',title);h.append(s);c.append(h)}c.append(...cl(kids));return c};
const row=(label,hint,ctl)=>{const g=el('div','grow');g.append(el('div','v2label',label));if(hint)g.append(el('div','v2hint',hint));return el('div','v2row',g,...cl(ctl))};
const toggle=(on,fn)=>{const b=el('button','v2switch'+(on?' on':''));b.type='button';b.setAttribute('role','switch');b.setAttribute('aria-checked',String(!!on));b.onclick=()=>{const v=!b.classList.contains('on');b.classList.toggle('on',v);b.setAttribute('aria-checked',String(v));fn(v)};return b};
const seg=(opts,cur,fn)=>{const w=el('div','v2seg');for(const o of opts){const v=o[0],label=o[1],ic=o[2];const b=el('button',v===cur?'on':'');b.type='button';if(ic)b.append(icon(ic));b.append(el('span','',label));b.onclick=()=>fn(v);w.append(b)}return w};
const field=(label,ctl)=>{const l=el('label','v2field');l.append(el('span','',label),...cl(ctl));return l};
const range=(label,key,min,max,step,fmt)=>{const cur=Number(V2.s[key]);const inp=el('input');inp.type='range';inp.min=String(min);inp.max=String(max);inp.step=String(step);inp.value=String(cur);const out=el('span','v2rangeVal',fmt(cur));inp.oninput=()=>{const n=Number(inp.value);V2.s[key]=n;out.textContent=fmt(n);saveLocalS();v2Apply()};inp.onchange=()=>{v2Save({[key]:Number(inp.value)})};return el('div','v2field',el('span','',label),el('div','v2rangeWrap',inp,out))};
const timeInput=(val,fn)=>{const i=el('input');i.type='time';i.value=val||'';i.dir='ltr';i.onchange=()=>fn(i.value);return i};
const fmtSize=n=>{n=Number(n)||0;if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(n<10240?1:0)+' KB';return (n/1048576).toFixed(1)+' MB'};
const fmtDate=at=>{try{return new Date(at).toLocaleString(lang==='ar'?'ar-DZ':lang,{dateStyle:'medium',timeStyle:'short'})}catch{return at?String(at):''}};
const copyText=async txt=>{try{await navigator.clipboard.writeText(txt);toast(t('copied'));return true}catch{return false}};
const tzOffset=()=>-new Date().getTimezoneOffset();

/* ============================================================
   PEOPLE (friends / requests / discover)
============================================================ */
let peopleSeq=0,peopleTimer=null;
function resultRow(r){
  const acts=[];
  if(r.state==='friend')acts.push(btn(el('span','row',icon('chat'),t('message')),()=>open(r.username,r.name||r.username),'primary'));
  else if(r.state==='incoming')acts.push(btn(el('span','row',icon('check'),t('accept')),async()=>{await relate(r.username,'accept');render()},'primary'));
  else if(r.state==='sent')acts.push(el('span','v2badge warn',t('requested')));
  else if(r.state==='none')acts.push(btn(el('span','row',icon('userPlus'),t('addFriend')),async()=>{await relate(r.username,'add');toast(t('done'));render()},'primary'));
  return el('div','v2row',avatar(r.name||r.username,false,r.username),el('div','grow',el('div','v2label cut',r.name||r.username),el('div','v2hint','@'+r.username)),el('div','v2rowAct',...acts));
}
async function runPeopleSearch(){
  const term=(V2.peopleQ||'').trim();
  const box=$('peopleResults');if(!box)return;
  if(term.replace(/^@/,'').length<2){box.replaceChildren(el('div','v2hint',t('searchPeople')));return}
  const my=++peopleSeq;
  box.replaceChildren(el('div','v2hint','…'));
  let rows;
  try{rows=await O.api('/chat/directory?q='+encodeURIComponent(term))}catch(e){if(my===peopleSeq&&box.isConnected)box.replaceChildren(el('div','v2hint',t('error')));return}
  if(my!==peopleSeq||!box.isConnected)return;
  rows=Array.isArray(rows)?rows:[];
  if(!rows.length){box.replaceChildren(el('div','v2empty',t('noResults')));return}
  box.replaceChildren(...rows.map(resultRow));
}
function personRow(r,acts,extra){
  const sub=el('div','v2hint','@'+r.username+(r.online?' · '+t('online'):''));
  return el('div','v2row',avatar(r.name||r.username,r.online,r.username),el('div','grow',el('div','v2label cut',r.name||r.username),sub),el('div','v2rowAct',...cl(acts,extra)));
}
function renderPeople(kind){
  const wrap=el('div','wrap col');
  const head=el('div','v2pageHead',el('h2','',t('people')),
    el('div','v2toolRow',
      btn(el('span','row',icon('users'),t('group')),()=>newGroup().catch(fail),'v2btnGhost'),
      btn(el('span','row',icon('megaphone'),t('newChannel')),()=>newChannelSheet(),'v2btnGhost')));
  wrap.append(head);
  /* find people */
  const q=el('input');q.id='peopleSearch';q.type='search';q.placeholder=t('searchPeople');q.dir='auto';q.value=V2.peopleQ||'';q.setAttribute('aria-label',t('findPeople'));
  const results=el('div','v2list');results.id='peopleResults';
  q.oninput=()=>{V2.peopleQ=q.value;clearTimeout(peopleTimer);peopleTimer=setTimeout(()=>{runPeopleSearch().catch(()=>{})},280)};
  q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const v=q.value.trim();if(v.replace(/^@/,'').length>=2)open(v.replace(/^@/,''),'').catch(()=>{});}};
  wrap.append(card(t('findPeople'),'search',field(t('findPh'),q),results));
  if((V2.peopleQ||'').trim())runPeopleSearch().catch(()=>{});else results.replaceChildren(el('div','v2hint',t('searchPeople')));
  /* incoming */
  const inc=rel.filter(r=>r.state==='incoming');
  wrap.append(card(t('incomingReq')+(inc.length?' ('+inc.length+')':''),'userPlus',
    ...(inc.length?inc.map(r=>personRow(r,[
      btn(el('span','row',icon('check'),t('accept')),async()=>{await relate(r.username,'accept');toast(t('done'));render()},'primary'),
      btn(el('span','row',icon('x'),t('decline')),async()=>{if(!confirm(t('sure')))return;await relate(r.username,'remove');render()},'v2btnGhost')
    ])):[el('div','v2hint',t('none'))])));
  /* outgoing */
  const out=rel.filter(r=>r.state==='sent');
  wrap.append(card(t('outgoingReq')+(out.length?' ('+out.length+')':''),'send',
    ...(out.length?out.map(r=>personRow(r,[
      el('span','v2badge warn',t('requested')),
      btn(el('span','row',icon('x'),t('cancel')),async()=>{await relate(r.username,'remove');render()},'v2btnGhost')
    ])):[el('div','v2hint',t('none'))])));
  /* friends */
  const frs=rel.filter(r=>r.state==='friend').sort((a,b)=>(b.online?1:0)-(a.online?1:0)||String(a.name||a.username).localeCompare(String(b.name||b.username)));
  wrap.append(card(t('friends')+(frs.length?' ('+frs.length+')':''),'users',
    ...(frs.length?frs.map(r=>personRow(r,[
      btn(el('span','row',icon('chat'),t('message')),()=>open(r.username,r.name||r.username),'primary'),
      btn(el('span','row',icon('ban'),t('block')),async()=>{if(!confirm(t('sure')))return;await relate(r.username,'block');toast(t('done'));render()},'v2btnGhost'),
      btn(icon('x'),async()=>{if(!confirm(t('sure')))return;await relate(r.username,'remove');toast(t('done'));render()},'v2btnGhost')
    ])):[el('div','v2hint',t('noChats'))])));
  /* blocked */
  const bl=rel.filter(r=>r.state==='blocked');
  if(bl.length){
    wrap.append(card(t('blockedUsers'),'ban',...bl.map(r=>personRow(r,[
      btn(el('span','row',icon('shieldCheck'),t('unblock')),async()=>{await relate(r.username,'unblock');toast(t('done'));render()},'v2btnGhost')
    ]))));
  }
  $('page').replaceChildren(wrap);
}

/* ============================================================
   VAULT
============================================================ */
async function loadVault(force){
  if(V2.vaultLoaded&&!force)return V2.vault;
  try{
    const rows=await O.api('/chat/vault');
    V2.vault=Array.isArray(rows)?rows:[];V2.vaultLoaded=true;
  }catch(e){V2.vault=Array.isArray(V2.vault)?V2.vault:[];V2.vaultLoaded=true;fail(e)}
  if(view==='vault')paintVaultList();
  return V2.vault;
}
const V_KINDS=[['all','vaultAll','grid'],['note','vNote','note'],['link','vLink','link'],['image','vImage','image'],['file','vFile','file'],['voice','vVoice','mic']];
const V_ICON={note:'note',link:'link',image:'image',file:'file',voice:'mic'};
const V_FALL={note:'vNote',link:'vLink',image:'vImage',file:'vFile',voice:'vVoice'};
function chipRow(items,cur,fn,cls){
  return items.map(([v,label,ic])=>{
    const b=el('button','chip'+(cur===v?' on':'')+(cls?' '+cls:''));
    b.type='button';if(ic)b.append(icon(ic));b.append(el('span','',label));
    b.onclick=()=>fn(v);return b;
  });
}
function paintVaultList(){
  const grid=$('vaultGrid');if(!grid)return;
  const kindsEl=$('vaultKinds'),foldEl=$('vaultFolders');
  const all=Array.isArray(V2.vault)?V2.vault:[];
  if(V2.vaultKind!=='all'&&!V_KINDS.some(k=>k[0]===V2.vaultKind))V2.vaultKind='all';
  if(kindsEl)kindsEl.replaceChildren(...chipRow(V_KINDS.map(([v,k,ic])=>[v,v==='all'?t(k):t(k),ic]),V2.vaultKind,v=>{V2.vaultKind=v;paintVaultList()},''));
  const folders=[...new Set(all.map(r=>String(r.folder||'').trim()).filter(Boolean))];
  if(foldEl){
    if(!folders.length)foldEl.hidden=true;
    else{
      foldEl.hidden=false;
      if(V2.vaultFolder&&!folders.includes(V2.vaultFolder))V2.vaultFolder='';
      const items=[['',t('folderNone'),'folder'],...folders.map(f=>[f,f,'folder'])];
      foldEl.replaceChildren(...chipRow(items,V2.vaultFolder,v=>{V2.vaultFolder=v;paintVaultList()},''));
    }
  }
  const q=(V2.vaultQ||'').trim().toLowerCase();
  const rows=all.filter(r=>{
    if(V2.vaultKind!=='all'&&r.kind!==V2.vaultKind)return false;
    if(V2.vaultFolder&&String(r.folder||'')!==V2.vaultFolder)return false;
    if(q){const hay=((r.title||'')+' '+(r.body||'')+' '+(r.name||'')+' '+(r.folder||'')).toLowerCase();if(!hay.includes(q))return false}
    return true;
  });
  if(!rows.length){
    grid.replaceChildren(el('div','v2empty',all.length?t('noResults'):t('vaultEmpty')));
    grid.firstChild.style.gridColumn='1/-1';
    return;
  }
  grid.replaceChildren(...rows.map(vaultCard));
}
function vaultCard(r){
  const kind=['note','link','image','file','voice'].includes(r.kind)?r.kind:'note';
  const title=r.title||t(V_FALL[kind]);
  const c=el('div','vcard v'+kind);
  c.append(el('div','vcardHead',el('span','vkind',icon(V_ICON[kind])),el('b','',title)));
  if(kind==='note'){
    const p=el('div','vcardBody',r.body||'');p.dir='auto';c.append(p);
  }else if(kind==='link'){
    const a=el('a','vcardBody',r.body||'');a.href=/^https?:\/\//i.test(r.body||'')?r.body:'#';a.target='_blank';a.rel='noopener noreferrer';a.dir='ltr';a.textContent=r.body||'';c.append(a);
  }else if(kind==='image'&&r.media){
    const src='/media/vault/'+r.id;
    const im=el('img','vcardImg');im.loading='lazy';im.decoding='async';im.alt=title;im.src=src;im.onclick=()=>{try{viewer(src,true)}catch{}};im.onerror=()=>{im.remove()};c.append(im);
  }else if(kind==='voice'&&r.media){
    const a=el('audio');a.controls=true;a.preload='metadata';a.src='/media/vault/'+r.id;c.append(a);
  }else if(kind==='file'&&r.media){
    const fname=r.name||title;
    c.append(el('div','vcardBody row',icon('file'),el('span','grow cut',fname),el('span','v2hint',fmtSize(r.size))));
  }
  const meta=el('div','vcardMeta');
  if(r.folder){
    const fb=el('button','v2badge');fb.type='button';fb.append(icon('folder'),el('span','',r.folder));
    fb.onclick=()=>{V2.vaultKind='all';V2.vaultFolder=r.folder;paintVaultList()};
    meta.append(fb);
  }
  meta.append(el('span','',fmtDate(r.at)));
  if(kind!=='note'&&kind!=='link'&&r.size)meta.append(el('span','','· '+fmtSize(r.size)));
  c.append(meta);
  const acts=el('div','vcardActs');
  if(kind==='note'||kind==='link'){
    const eb=el('button');eb.type='button';eb.append(icon('edit'),el('span','',t('editNote')));eb.onclick=()=>vaultEditor(kind,r);acts.append(eb);
  }
  if(r.media){
    const dl=el('a');dl.className='tool';dl.href='/media/vault/'+r.id;dl.download=r.name||title;dl.append(icon('download'),el('span','',t('download')));
    acts.append(dl);
  }
  const tb=el('button');tb.type='button';tb.className='v2btnDanger';tb.append(icon('trash'),el('span','',t('delete')));
  tb.onclick=async()=>{
    if(!confirm(t('sure')))return;
    try{await O.api('/chat/vault/delete',{id:r.id});toast(t('done'));await loadVault(true)}catch(e){fail(e)}
  };
  acts.append(tb);
  c.append(acts);
  return c;
}
function renderVault(){
  const wrap=el('div','wrap col');
  const head=el('div','v2pageHead',el('h2','',t('vault')),
    el('div','v2toolRow',
      btn(el('span','row',icon('note'),t('addNote')),()=>vaultEditor('note',null),'primary'),
      btn(el('span','row',icon('link'),t('addLink')),()=>vaultEditor('link',null),'v2btnGhost'),
      btn(el('span','row',icon('upload'),t('uploadFile')),()=>vaultPick(),'v2btnGhost')));
  wrap.append(head);
  const q=el('input');q.type='search';q.placeholder=t('vaultSearch');q.dir='auto';q.value=V2.vaultQ||'';q.setAttribute('aria-label',t('vaultSearch'));
  q.oninput=()=>{V2.vaultQ=q.value;paintVaultList()};
  const kindsEl=el('div','vchips');kindsEl.id='vaultKinds';
  const foldEl=el('div','vchips');foldEl.id='vaultFolders';foldEl.hidden=true;
  wrap.append(card('',null,q,kindsEl,foldEl),el('div','v2desc',t('vaultPrivate')));
  wrap.lastChild.style.paddingInlineStart='4px';
  const grid=el('div','vaultGrid');grid.id='vaultGrid';
  wrap.append(grid);
  $('page').replaceChildren(wrap);
  paintVaultList();
  if(!V2.vaultLoaded)loadVault().catch(()=>{});
}
function vaultEditor(kind,row){
  const isLink=kind==='link';
  const title=el('input');title.placeholder=t('noteTitle');title.maxLength=200;title.dir='auto';title.value=row?.title||'';
  const url=el('input');url.type='url';url.placeholder='https://…';url.dir='ltr';url.maxLength=2000;url.value=isLink?(row?.body||''):'';
  const body=el('textarea');body.rows=7;body.placeholder=t('noteBody');body.maxLength=20000;body.dir='auto';body.value=isLink?'':(row?.body||'');
  const folder=el('input');folder.placeholder=t('folderNone');folder.maxLength=60;folder.dir='auto';folder.value=row?.folder||'';folder.setAttribute('list','vaultFolderList');
  const dl=el('datalist');dl.id='vaultFolderList';
  const opts=[...new Set((V2.vault||[]).map(r=>String(r.folder||'').trim()).filter(Boolean))];
  for(const f of opts){const o=el('option');o.value=f;dl.append(o)}
  sheet(row?.id?'editNote':(isLink?'addLink':'addNote'),
    field(t('noteTitle'),title),
    isLink?field(t('linkUrl'),url):field(t('noteBody'),body),
    folder,dl,
    el('div','v2hint',t('vaultPrivate')),
    btn(el('span','row',icon('check'),t('save')),async()=>{
      const ttl=title.value.trim(),bd=(isLink?url.value:body.value).trim(),fd=folder.value.trim();
      if(isLink&&!/^https?:\/\/\S+$/i.test(bd))return toast(t('linkUrl'));
      if(!isLink&&!ttl&&!bd)return toast(t('noteBody'));
      const finalTitle=ttl||(isLink?bd.replace(/^https?:\/\//i,'').slice(0,60):bd.slice(0,40));
      const payload={...(row?.id?{id:row.id}:{}),kind:isLink?'link':'note',title:finalTitle,body:bd,folder:fd,media:null,name:null};
      await O.api('/chat/vault',payload);
      dlg.close();toast(t('savedToVault'));await loadVault(true);
    },'primary'));
  dlg.classList.add('v2wide');
  setTimeout(()=>{(isLink?url:title).focus()},80);
}
function vaultPick(){
  const f=el('input');f.type='file';
  f.accept='image/jpeg,image/png,image/webp,audio/webm,audio/ogg,audio/mp4,.webm,.ogg,.m4a,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.zip';
  f.onchange=async()=>{
    const file=f.files[0];if(!file)return;
    try{
      let kind='file',blob=file,name=file.name||'file';
      if(/^image\//.test(file.type)||/\.(jpe?g|png|webp)$/i.test(name)){kind='image';name=(name.replace(/\.[^.]+$/,'')||'image')+'.jpg';blob=await jpeg(file)}
      else if(/^audio\/(webm|ogg|mp4)/.test(file.type)||/\.(webm|ogg|m4a)$/i.test(name)){kind='voice';name=name||'voice.webm';blob=file}
      else if(/^video\//.test(file.type)||/\.(mp4|webm|mov|m4v)$/i.test(name)){toast(t('vaultCantVideo'));return}
      await upload('/chat/vault/upload?'+new URLSearchParams({kind,name}).toString(),blob);
      toast(t('savedToVault'));await loadVault(true);
    }catch(e){fail(e)}
  };
  f.click();
}

/* ============================================================
   CHANNELS
============================================================ */
let chSeq=0,chTimer=null;
async function loadChannels(force){
  if(V2.channelsLoaded&&!force)return V2.channels;
  try{
    const q=(V2.chQ||'').trim();
    const rows=await O.api('/chat/channels'+(q?'?q='+encodeURIComponent(q):''));
    V2.channels=Array.isArray(rows)?rows:[];V2.channelsLoaded=true;
  }catch(e){V2.channels=Array.isArray(V2.channels)?V2.channels:[];V2.channelsLoaded=true;fail(e)}
  if(view==='channels')paintChannelsList();
  return V2.channels;
}
U.setLoadChannels(loadChannels);

function paintChannelsList(){
  const box=$('chList');if(!box)return;
  const cs=Array.isArray(V2.channels)?V2.channels:[];
  if(!cs.length){
    box.replaceChildren(el('div','v2empty',(V2.chQ||'').trim()?t('noResults'):t('noChannels')));
    return;
  }
  box.replaceChildren(...cs.map(c=>{
    const r=el('div','chCard');
    const meta=[];
    if(c.handle)meta.push(el('span','','@'+c.handle));
    meta.push(el('span','v2badge'+(c.isPublic?'':' warn'),c.isPublic?t('channelPublicTag'):t('channelPrivate')));
    if(c.approval)meta.push(el('span','v2badge warn',t('approvalTag')));
    if(c.admin)meta.push(el('span','v2badge ok',t('adminR')));
    if(c.requested&&!c.joined)meta.push(el('span','v2badge warn',t('requested')));
    r.append(el('div','chHead',avatar(c.name||'#',false,null,c.avatar?c.id:null),
      el('div','grow',el('b','',c.name||''),el('div','chMeta',...meta))));
    if(c.description){const d=el('div','chDesc',c.description);d.dir='auto';r.append(d)}
    r.append(el('div','chStats',
      el('span','',el('b','',String(c.followers??0)),' '+t('followers')),
      el('span','',el('b','',String(c.posts??0)),' '+t('posts'))));
    const acts=el('div','chActs');
    if(c.admin){
      acts.append(btn(el('span','row',icon('gear'),t('channelSettings')),()=>open('g:'+c.id,c.name).then(()=>U.channelManage({id:c.id})).catch(fail),'v2btnGhost'));
    }
    if(c.joined){
      acts.append(btn(el('span','row',icon('chat'),t('openChat')),()=>open('g:'+c.id,c.name).catch(fail),'primary'));
    }else if(c.requested){
      acts.append(el('span','v2badge warn',t('requested')));
    }else{
      acts.append(btn(el('span','row',icon('userPlus'),t('join')),async()=>{
        const res=await O.api('/chat/channel/join',{id:c.id});
        if(res.pending){toast(t('joinRequested'));await loadChannels(true);return}
        toast(t('joinedChannel'));V2.channelsLoaded=false;
        await refresh();
        await open('g:'+res.id,res.title||c.name);
        loadChannels(true).catch(()=>{});
      },'primary'));
    }
    r.append(acts);
    return r;
  }));
}
function renderChannels(){
  const wrap=el('div','wrap col');
  const ref=btn(icon('refresh'),()=>loadChannels(true),'v2btnGhost');ref.title=t('refresh');ref.setAttribute('aria-label',ref.title);
  const head=el('div','v2pageHead',el('h2','',t('channels')),
    el('div','v2toolRow',btn(el('span','row',icon('plus'),t('newChannel')),()=>newChannelSheet(),'primary'),ref));
  const q=el('input');q.type='search';q.placeholder=t('searchChannels');q.dir='auto';q.value=V2.chQ||'';q.setAttribute('aria-label',t('searchChannels'));
  q.oninput=()=>{V2.chQ=q.value;clearTimeout(chTimer);chTimer=setTimeout(()=>{loadChannels(true).catch(()=>{})},320)};
  const list=el('div','v2list');list.id='chList';
  wrap.append(head,card('',null,q),list,el('div','v2desc',t('channelSub')));
  wrap.lastChild.style.paddingInlineStart='4px';
  $('page').replaceChildren(wrap);
  paintChannelsList();
  if(!V2.channelsLoaded)loadChannels().catch(()=>{});
}
function newChannelSheet(){
  const title=el('input');title.placeholder=t('channelName');title.maxLength=60;title.dir='auto';
  const handle=el('input');handle.placeholder='a-z0-9_';handle.maxLength=24;handle.dir='ltr';
  const desc=el('textarea');desc.rows=2;desc.maxLength=300;desc.placeholder=t('channelDesc');desc.dir='auto';
  let isPublic=true,approval=false;
  const checks=el('div','v2checks');
  const frs=rel.filter(r=>r.state==='friend');
  const boxes=frs.map(r=>{
    const cb=el('input');cb.type='checkbox';cb.value=r.username;
    checks.append(el('label','v2check',cb,avatar(r.name||r.username,false,r.username),el('span','',r.name||r.username)));
    return cb;
  });
  if(!frs.length)checks.append(el('div','v2hint',t('none')));
  sheet('newChannel',
    el('div','v2desc',t('channelSub')),
    field(t('channelName'),title),
    field(t('channelHandle'),handle),
    field(t('channelDesc'),desc),
    row(t('channelPublic'),null,toggle(true,v=>{isPublic=v})),
    row(t('channelApproval'),null,toggle(false,v=>{approval=v})),
    el('div','col',el('span','dim',t('channelMembers')),checks),
    btn(el('span','row',icon('check'),t('createChannel')),async()=>{
      const ttl=title.value.trim();if(!ttl)return toast(t('channelName'));
      const members=boxes.filter(c=>c.checked).map(c=>c.value);
      const body={title:ttl,description:desc.value.trim(),isPublic,members};
      const h=handle.value.trim().replace(/^@/,'').toLowerCase();
      if(h)body.handle=h;
      const res=await O.api('/chat/channels',body);
      if(isPublic&&approval){try{await O.api('/chat/channel',{id:res.id,action:'update',isPublic:true,approval:true})}catch{}}
      dlg.close();toast(t('done'));V2.channelsLoaded=false;
      await refresh();
      await open('g:'+res.id,res.title||ttl);
    },'primary'));
  dlg.classList.add('v2wide');
  setTimeout(()=>title.focus(),80);
}
U.newChannelSheet=newChannelSheet;

/* ============================================================
   SETTINGS
============================================================ */
const RULE_LABEL={custom:'ruleCustom',unread:'ruleUnread',personal:'rulePersonal',groups:'ruleGroups',channels:'ruleChannels',important:'ruleImportant',archived:'ruleArchived'};
const WPS=['aurora','midnight','ocean','sunset','forest','rose','mesh','plain'];
const wpLabel=k=>t('wp'+k[0].toUpperCase()+k.slice(1));
const SET_TABS=[['account','tabAccount','user'],['appearance','tabAppearance','palette'],['chat','tabChat','chat'],['privacy','tabPrivacy','lock'],['focus','tabFocus','moon'],['folders','tabFolders','folder'],['security','tabSecurity','shield'],['about','tabAbout','info']];
function renderSettings(){
  const wrap=el('div','wrap col');
  const head=el('div','v2pageHead',el('h2','',t('settings')));
  if(!SET_TABS.some(x=>x[0]===V2.stab))V2.stab='account';
  const tabs=el('div','v2tabs');
  for(const [id,key,ic] of SET_TABS){
    const b=el('button',V2.stab===id?'on':'');b.type='button';b.append(icon(ic),el('span','',t(key)));
    b.onclick=()=>{if(V2.stab===id)return;V2.stab=id;render()};
    tabs.append(b);
  }
  const body=el('div','col');body.style.gap='14px';
  try{
    if(V2.stab==='account')tabAccount(body);
    else if(V2.stab==='appearance')tabAppearance(body);
    else if(V2.stab==='chat')tabChat(body);
    else if(V2.stab==='privacy')tabPrivacy(body);
    else if(V2.stab==='focus')tabFocus(body);
    else if(V2.stab==='folders')tabFolders(body);
    else if(V2.stab==='security')tabSecurity(body);
    else tabAbout(body);
  }catch(e){try{console.error(e)}catch{};body.append(el('div','v2empty',t('error')))}
  wrap.append(head,tabs,body);
  $('page').replaceChildren(wrap);
}

/* ---------- Account tab ---------- */
function tabAccount(body){
  const initial=Array.from(String(me.name||me.username||'?'))[0]||'?';
  const avWrap=el('div','v2bigAv',initial);
  try{if(me.username)avWrap.append(photo(me.username))}catch{}
  const info=el('div','v2big',avWrap,el('div','grow',
    el('div','idName',me.name||me.username||''),el('div','idHandle','@'+(me.username||'')),el('div','v2hint',me.email||'')));
  const acts=el('div','v2rowAct',
    btn(el('span','row',icon('edit'),t('profile')),profile,'primary'),
    btn(el('span','row',icon('cam'),t('changeP')),chooseAvatar,'v2btnGhost'),
    btn(el('span','row',icon('x'),t('delP')),async()=>{await O.api('/media/avatar/delete',{});version=Date.now();boot()},'v2btnGhost'));
  body.append(card(t('profile'),'user',info,acts));

  /* Chatly ID */
  const idBox=el('div','idCard',el('div','v2hint','…'));
  const addBtn=btn(el('span','row',icon('userPlus'),t('addById')),()=>{
    go('friends');
    setTimeout(()=>{const s=$('peopleSearch');if(s){try{s.focus();s.scrollIntoView({block:'center'})}catch{}}},100);
  },'primary');
  O.api('/chat/id').then(d=>{
    const u=d?.username||me.username;
    const link=location.origin+(String(d?.link||'').startsWith('/')?d.link:'/id/'+encodeURIComponent(u));
    const qrSrc=String(d?.qr||'').startsWith('data:')?d.qr:(d?.qr||'/id/'+encodeURIComponent(u)+'/qr.svg');
    const qrImg=el('img');qrImg.src=qrSrc;qrImg.alt=t('idQr');qrImg.loading='lazy';
    const qrBox=el('div','qrBox',qrImg);
    const inp=el('input');inp.readOnly=true;inp.value=link;inp.dir='ltr';inp.onfocus=()=>inp.select();inp.setAttribute('aria-label',t('idLink'));
    const cp=btn(icon('copy'),()=>copyText(link),'tool');cp.title=t('copyCode');cp.setAttribute('aria-label',cp.title);
    const share=async()=>{
      const text=t('idAddMe')+': '+link;
      try{if(navigator.share)await navigator.share({title:t('idTitle'),text,url:link});else await copyText(text)}catch{}
    };
    const sh=btn(icon('share'),share,'tool');sh.title=t('share');sh.setAttribute('aria-label',sh.title);
    const wrap=el('div','idWrap',el('div','idName',d?.name||me.name||u),el('div','idHandle','@'+u),el('div','v2hint',t('idLink')),
      el('div','idLinkRow',inp,cp,sh));
    idBox.replaceChildren(qrBox,wrap);
  }).catch(()=>{idBox.replaceChildren(el('div','v2hint',t('error')))});
  body.append(card(t('chatlyId'),'qr',el('div','v2desc',t('idHint')),idBox,addBtn));

  /* Birthday & occasions */
  const bday=el('input');bday.type='date';bday.min='1900-01-01';bday.max=todayStr();bday.value=me.birthday||'';bday.style.width='auto';
  const saveBday=async date=>{
    try{
      const r=await O.api('/auth/birthday',{date});
      me.birthday=r.birthday||'';
      toast(date?t('birthdaySaved'):t('done'));
      occData=null;
      loadOccasions().then(()=>{if(view==='settings'&&V2.stab==='account'&&!dlg.open)render()});
    }catch(e){fail(e)}
  };
  const occBox=el('div','col');
  if(occData)paintOcc(occBox);else{occBox.append(el('div','v2hint','…'));loadOccasions().then(()=>{if(occBox.isConnected)paintOcc(occBox)})}
  body.append(card(t('birthday'),'gift',
    el('div','v2desc',t('birthdayHint')),
    bday,
    el('div','v2rowAct',
      btn(el('span','row',icon('check'),t('save')),()=>saveBday(bday.value),'primary'),
      btn(el('span','row',icon('x'),t('birthdayClear')),()=>saveBday(''),'v2btnGhost'),
      btn(el('span','row',icon('star'),t('closeFriends')),()=>closeFriendsSheet().catch(fail),'v2btnGhost')),
    el('div','col',el('span','dim',t('occasions')),occBox)));

  /* Phone */
  body.append(card(t('phone'),'phone',
    row(t('phone'),t('privPhone'),btn(el('span','row',icon('phone'),t('setPhone')),()=>ask('phone',[['phone','tel']],'/auth/phone/send',()=>ask('code',[['code']],'/auth/phone/verify')),'v2btnGhost'))));

  /* Other accounts */
  const accBox=el('div','col',el('div','v2hint','…'));
  const addAccRow=el('div','v2toolRow',btn(el('span','row',icon('plus'),t('addAcc')),()=>{$('app').hidden=true;signIn(true)},'v2btnGhost'));
  O.api('/auth/accounts').then(list=>{
    const arr=Array.isArray(list)?list:[];
    const have=new Set(arr.map(a=>String(a.email||'').toLowerCase())),myMail=String(me.email||'').toLowerCase();
    const rows=arr.filter(a=>!a.current).map(a=>el('div','v2row',avatar(a.name||a.email,false,a.username),
      el('div','grow',el('div','v2label cut',a.name||a.email),el('div','v2hint',a.email)),
      btn(el('span','row',icon('swap'),t('openChat')),()=>useAccount(a.email),'v2btnGhost')));
    for(const a of savedAccounts()){
      if(have.has(a.email)||a.email===myMail)continue;
      rows.push(el('div','v2row',avatar(a.name||a.username||a.email,false,a.username),
        el('div','grow',el('div','v2label cut',a.name||a.username||a.email),el('div','v2hint',a.email)),
        btn(el('span','row',icon('key'),t('openChat')),()=>{$('app').hidden=true;signInAs(a.email)},'v2btnGhost')));
    }
    accBox.replaceChildren(...(rows.length?rows:[el('div','v2hint',t('none'))]),addAccRow);
  }).catch(()=>{accBox.replaceChildren(el('div','v2hint',t('none')),addAccRow)});
  body.append(card(t('accounts'),'users',el('div','v2desc',t('accHint')),accBox));

  /* Danger zone */
  const dc=card(t('dangerZone'),'shield',
    row(t('logout'),null,btn(el('span','row',icon('logOut'),t('logout')),async()=>{await O.api('/auth/logout',{});window.ChatlyNative?.kick?.();location.reload()},'v2btnGhost')),
    row(t('delAcc'),t('delWarn'),btn(el('span','row',icon('trash'),t('delAcc')),()=>sheet('delAcc',
      el('div','dim',t('delWarn')),
      form([['password','password']],'delAcc',async v=>{if(!confirm(t('sure')))return;await O.api('/chat/delete-account',v);forgetAccount(me.email);location.reload()})),'v2btnDanger')));
  dc.classList.add('v2danger');
  body.append(dc);
}

/* ---------- Appearance tab ---------- */
function tabAppearance(body){
  const s=V2.s;
  body.append(card(t('theme'),'palette',
    seg([['light',t('light')],['dark',t('dark')],['system',t('system')]],s.theme,v=>{v2Save({theme:v});render()})));
  const sw=el('div','v2swatches');
  for(const [c,k] of ACCENTS){
    const b=el('button','v2swatch'+(String(s.accent).toLowerCase()===c.toLowerCase()?' on':''));b.type='button';
    b.style.background=c;b.title=t(k);b.setAttribute('aria-label',t(k));
    b.onclick=()=>{v2Save({accent:c});render()};
    sw.append(b);
  }
  const mkColor=(label,key,fb)=>{const i=el('input');i.type='color';i.value=/^#[0-9a-f]{6}$/i.test(s[key]||'')?s[key]:fb;i.onchange=()=>{v2Save({[key]:i.value});render()};return field(label,i)};
  body.append(card(t('accent'),'sparkles',
    el('div','v2field',el('span','',t('accent')),sw),
    el('div','v2grid2',mkColor(t('customColor'),'accent','#4c7dff'),mkColor(t('accent2'),'accent2','#7c5cff'))));
  body.append(card(t('appearance'),'sliders',
    range(t('glass'),'blur',0,48,1,n=>Math.round(n)+'px'),
    range(t('glow'),'glow',0,1,0.05,n=>Math.round(n*100)+'%'),
    row(t('density'),null,seg([['comfortable',t('comfortable')],['compact',t('compact')]],s.density,v=>{v2Save({density:v});render()})),
    row(t('motion'),null,toggle(s.motion,v=>v2Save({motion:v}))),
    row(t('adaptive'),t('adaptiveHint'),toggle(s.adaptive,v=>v2Save({adaptive:v}))),
    row(t('lite'),t('liteHint'),toggle(liteOn,v=>{liteOn=v;store('lite',v?'1':'');applyLite();for(const cid of shown.keys())repaint(cid);render()}))));
  /* wallpapers */
  const mainGrid=el('div','wallGrid');
  for(const k of WPS){
    const b=el('button','wallCard wp-'+k+(s.wallpaper===k?' on':''));b.type='button';
    b.append(el('span','',wpLabel(k)));
    b.title=wpLabel(k);b.setAttribute('aria-label',t('wallpaper')+': '+wpLabel(k));
    b.onclick=()=>{v2Save({wallpaper:k});render()};
    mainGrid.append(b);
  }
  const chatGrid=el('div','wallGrid');
  {
    const cur=!s.chatWallpaper;
    const b=el('button','wallCard wp-auto'+(cur?' on':''));b.type='button';
    b.append(icon('sparkles'),el('span','',t('autoWp')));
    b.title=t('autoWp');b.setAttribute('aria-label',t('chatWallpaper')+': '+t('autoWp'));
    b.onclick=()=>{v2Save({chatWallpaper:''});render()};
    chatGrid.append(b);
  }
  for(const k of WPS){
    const b=el('button','wallCard wp-'+k+(s.chatWallpaper===k?' on':''));b.type='button';
    b.append(el('span','',wpLabel(k)));
    b.title=wpLabel(k);b.setAttribute('aria-label',t('chatWallpaper')+': '+wpLabel(k));
    b.onclick=()=>{v2Save({chatWallpaper:k});render()};
    chatGrid.append(b);
  }
  body.append(card(t('wallpaper'),'image',mainGrid),card(t('chatWallpaper'),'chat',chatGrid));
}

/* ---------- Chat tab ---------- */
function tabChat(body){
  const s=V2.s,e2e=s.deliveryMode==='e2e';
  body.append(card(t('delivery'),'shield',
    seg([['readable',t('delReadable')],['e2e',t('delE2e')]],s.deliveryMode,v=>{
      if(v===V2.s.deliveryMode)return;
      v2Save({deliveryMode:v});
      if(v==='e2e'){try{setupKeys().catch(fail)}catch{}}
      else{try{for(const cid of shown.keys())repaint(cid)}catch{}}
      toast(t('done'));render();
    }),
    el('div','v2row',el('div','grow',el('div','v2desc',e2e?t('delE2eHint'):t('delReadableHint'))),
      el('span','v2badge'+(e2e?' warn':' ok'),e2e?t('delE2e'):t('delReadable')))));

  /* sounds & notifications */
  const vol=el('input');vol.type='range';vol.min='0';vol.max='1';vol.step='0.1';vol.value=String(store('vol')??0.5);
  const volOut=el('span','v2rangeVal',Math.round(Number(vol.value)*100)+'%');
  vol.oninput=()=>{store('vol',vol.value);volOut.textContent=Math.round(Number(vol.value)*100)+'%'};
  const notifKids=[
    row(t('sound'),null,toggle(s.notifications.sound,v=>{v2Save({notifications:{sound:v}});store('sound',v?'on':'off')})),
    el('div','v2field',el('span','',t('volume')),el('div','v2rangeWrap',vol,volOut)),
    row(t('preview'),t('previewHint'),toggle(s.notifications.preview,v=>{v2Save({notifications:{preview:v}});render()})),
    el('div','v2rowAct',
      btn(el('span','row',icon('volume'),t('test')),()=>{lastSound=0;chime()},'v2btnGhost'),
      btn(el('span','row',icon('bell'),t('pushOn')),()=>enablePush(),'v2btnGhost'),
      btn(el('span','row',icon('send2'),t('pushTest')),async()=>{const r=await O.api('/chat/push/test',{});toast(r?.sent?t('pushDone'):t('pushNone'))},'v2btnGhost'))
  ];
  if(window.Notification&&Notification.permission==='default'){
    notifKids.splice(3,0,btn(el('span','row',icon('bell'),t('allow')),()=>Notification.requestPermission().then(()=>render()),'v2btnGhost'));
  }
  if(window.Notification&&Notification.permission==='granted')notifKids.push(el('div','v2hint',t('pushEnabled')));
  if(!pushSupported())notifKids.push(el('div','v2hint',t('pushUnsupported')));
  body.append(card(t('sounds'),'bell',...notifKids));

  /* scheduled messages */
  const schedBox=el('div','col');
  try{paintSched(schedBox)}catch{}
  body.append(card(t('scheduled'),'clock',el('div','v2desc',t('scheduleNote')),schedBox));
}

/* ---------- Privacy tab ---------- */
function tabPrivacy(body){
  const p=V2.s.privacy;
  const P3=[[ 'everyone',t('privEveryone')],['friends',t('privFriends')],['nobody',t('privNobody')]];
  body.append(card(t('tabPrivacy'),'lock',
    row(t('privLastSeen'),null,seg(P3,p.lastSeen,v=>{v2Save({privacy:{lastSeen:v}},true);render()})),
    row(t('privOnline'),null,toggle(p.online,v=>{v2Save({privacy:{online:v}},true);render()})),
    row(t('privRead'),null,toggle(p.readReceipts,v=>{v2Save({privacy:{readReceipts:v}},true);render()})),
    row(t('privPhoto'),null,seg(P3,p.profilePhoto,v=>{v2Save({privacy:{profilePhoto:v}},true);render()})),
    row(t('privPhone'),null,toggle(p.phoneSearch,v=>{v2Save({privacy:{phoneSearch:v}},true);render()})),
    el('div','v2desc',t('privHint'))));
  const bl=rel.filter(r=>r.state==='blocked');
  body.append(card(t('blockedUsers'),'ban',
    ...(bl.length?bl.map(r=>el('div','v2row',avatar(r.name||r.username,false,r.username),
      el('div','grow',el('div','v2label cut',r.name||r.username),el('div','v2hint','@'+r.username)),
      btn(el('span','row',icon('shieldCheck'),t('unblock')),async()=>{await relate(r.username,'unblock');toast(t('done'));render()},'v2btnGhost')))
    :[el('div','v2hint',t('noBlocked'))])));
}

/* ---------- Focus tab ---------- */
function tabFocus(body){
  const upd=patch=>{v2Save({focus:{...patch,tzOffset:tzOffset()}},true);render()};
  const f=V2.s.focus,qActive=quietNow(f);
  const qHead=el('div','row',el('div','grow',el('div','v2label',t('quietHours'))),...(qActive?[el('span','v2badge ok',t('quietOn'))]:[]));
  const qInputs=el('div','v2rowAct',
    el('span','v2hint',t('quietFrom')),timeInput(f.quietStart,v=>upd({quietStart:v})),
    el('span','v2hint',t('quietTo')),timeInput(f.quietEnd,v=>upd({quietEnd:v})),
    btn(el('span','row',icon('x'),t('quietClear')),()=>upd({quietStart:'',quietEnd:''}),'v2btnGhost'));
  body.append(card(t('tabFocus'),'moon',
    el('div','v2desc',t('focusHint')),
    row(t('focusDnd'),t('focusDndHint'),toggle(f.dnd,v=>upd({dnd:v}))),
    el('div','v2row col',qHead,qInputs),
    row(t('muteGroups'),null,toggle(f.muteGroups,v=>upd({muteGroups:v}))),
    row(t('muteChannels'),null,toggle(f.muteChannels,v=>upd({muteChannels:v}))),
    row(t('importantOnly'),null,toggle(f.importantOnly,v=>upd({importantOnly:v})))));
}

/* ---------- Folders tab ---------- */
function tabFolders(body){
  const box=el('div','col');
  const fs=Array.isArray(V2.folders)?V2.folders:[];
  if(!fs.length)box.append(el('div','v2empty',t('noFolders')));
  for(const f of fs){
    const convN=(f.convs||[]).length;
    const hint=t(RULE_LABEL[f.rule]||'ruleCustom')+(convN?' · '+convN+' '+t('chats'):'');
    const iconSpan=el('span','vkind');iconSpan.style.cssText='width:34px;height:34px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent);flex:none';
    iconSpan.append(icon(I[f.icon]?f.icon:'folder'));
    box.append(el('div','v2row',iconSpan,
      el('div','grow',el('div','v2label',f.name),el('div','v2hint',hint)),
      el('div','v2rowAct',
        btn(icon('edit'),()=>U.folderEditor(f),'v2btnGhost'),
        btn(icon('trash'),async()=>{
          if(!confirm(t('sure')))return;
          await O.api('/chat/folders/delete',{id:f.id});
          if(V2.inbox==='f:'+f.id)V2.inbox='all';
          toast(t('done'));
          await U.loadFolders(true);
          if(view==='settings'&&!dlg.open)render();
        },'v2btnDanger'))));
  }
  box.append(el('div','v2toolRow',btn(el('span','row',icon('folderPlus'),t('newFolder')),()=>U.folderEditor(null),'primary')));
  body.append(card(t('folders'),'folder',el('div','v2desc',t('folderHint')),box));
  if(!V2.foldersLoaded&&!V2._foldReq){
    V2._foldReq=true;
    U.loadFolders(true).then(()=>{V2._foldReq=false;if(view==='settings'&&V2.stab==='folders'&&!dlg.open)render()}).catch(()=>{V2._foldReq=false});
  }
}

/* ---------- Security tab ---------- */
async function paint2faCard(box){
  let st;
  try{st=await O.api('/auth/2fa')}catch{if(box.isConnected)box.replaceChildren(el('div','v2hint',t('error')));return}
  if(!box.isConnected)return;
  const on=!!st.enabled;
  const badge=el('span','v2badge'+(on?' ok':' warn'),on?t('twofaOn'):t('twofaOff'));
  const act=on
    ?btn(el('span','row',icon('shieldCheck'),t('twofaDisable')),()=>disable2fa(box),'v2btnDanger')
    :btn(el('span','row',icon('shield'),t('twofaEnable')),()=>setup2fa(box),'primary');
  box.replaceChildren(
    el('div','v2row',el('div','grow',el('div','v2label',t('twofa')),el('div','v2hint',on?t('twofaOn'):t('twofaOff'))),badge),
    el('div','v2desc',t('twofaScan')),
    act);
}
function showRecovery(box,codes){
  const recBox=el('div','recoveryBox',...codes.map(c=>el('span','',c)));
  const copyAll=()=>copyText(codes.join('\n'));
  const dl=()=>{
    const blob=new Blob([codes.join('\n')+'\n'],{type:'text/plain'});
    const a=el('a');a.href=URL.createObjectURL(blob);a.download='chatly-recovery-codes.txt';
    document.body.append(a);a.click();
    setTimeout(()=>{try{URL.revokeObjectURL(a.href)}catch{};a.remove()},500);
  };
  sheet('twofaRecovery',
    el('div','row',el('span','v2badge ok',t('twofaEnabled'))),
    el('div','v2desc',t('twofaRecoveryHint')),
    recBox,
    el('div','v2rowAct',
      btn(el('span','row',icon('copy'),t('copyCode')),copyAll,'v2btnGhost'),
      btn(el('span','row',icon('download'),t('downloadCodes')),dl,'v2btnGhost')),
    btn(el('span','row',icon('check'),t('savedCodes')),()=>{dlg.close();toast(t('done'));paint2faCard(box)},'primary'));
  dlg.classList.add('v2wide');
}
async function setup2fa(box){
  let d;
  try{d=await O.api('/auth/2fa/setup',{})}catch(e){return fail(e)}
  const qr=el('img');qr.src=d.qr;qr.alt=t('idQr');
  const code=el('input');code.inputMode='numeric';code.autocomplete='one-time-code';code.placeholder='123456';code.maxLength=10;code.dir='ltr';
  const sec=el('code','',d.secret||'');
  const cp=btn(icon('copy'),()=>copyText(d.secret||''),'v2btnGhost');cp.title=t('copyCode');cp.setAttribute('aria-label',cp.title);
  sheet('twofaSetupTitle',
    el('div','v2desc',t('twofaScan')),
    el('div','qrBig',qr),
    el('div','col',el('span','dim',t('twofaSecret')),el('div','secretBox',sec,cp)),
    field(t('twofaCode'),code),
    btn(el('span','row',icon('check'),t('twofaConfirm')),async()=>{
      const c=code.value.trim();if(!c)return toast(t('twofaNeed'));
      const r=await O.api('/auth/2fa/enable',{code:c});
      showRecovery(box,Array.isArray(r.recovery)?r.recovery:[]);
    },'primary'));
  dlg.classList.add('v2wide');
  setTimeout(()=>code.focus(),80);
}
function disable2fa(box){
  const pw=el('input');pw.type='password';pw.autocomplete='current-password';pw.dir='ltr';
  const code=el('input');code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=16;code.dir='ltr';
  sheet('twofaDisable',
    el('div','v2desc',t('twofaLoginHint')),
    field(t('password'),pw),field(t('twofaCode'),code),
    btn(el('span','row',icon('x'),t('twofaDisable')),async()=>{
      if(!pw.value||!code.value.trim())return toast(t('twofaNeed'));
      await O.api('/auth/2fa/disable',{password:pw.value,code:code.value.trim()});
      dlg.close();toast(t('done'));paint2faCard(box);
    },'v2btnDanger'));
  dlg.classList.add('v2wide');
  setTimeout(()=>pw.focus(),80);
}
function tabSecurity(body){
  const twoBox=el('div','col',el('div','v2hint','…'));
  paint2faCard(twoBox);
  body.append(card(t('twofa'),'shieldCheck',twoBox));

  /* active sessions */
  const sessBox=el('div','col',el('div','v2hint','…'));
  const isPhone=dev=>/mobile|android|ios|iphone|ipad/i.test(String(dev||''));
  const paintSessions=async()=>{
    let rows;try{rows=await O.api('/auth/sessions')}catch{rows=[]}
    rows=Array.isArray(rows)?rows:[];
    if(!sessBox.isConnected)return;
    const kids=rows.map(x=>el('div','v2row',icon(isPhone(x.device)?'smartphone':'monitor'),
      el('div','grow',el('div','v2label cut',x.device||t('unknownDevice')),el('div','v2hint',fmtDate(x.at))),
      x.current?el('span','v2badge ok',t('currentSession')):btn(el('span','row',icon('logOut'),t('revoke')),async()=>{
        await O.api('/auth/sessions/revoke',{id:x.id});toast(t('done'));paintSessions();
      },'v2btnGhost')));
    if(!kids.length)kids.push(el('div','v2hint',t('none')));
    if(rows.some(x=>!x.current))kids.push(el('div','v2toolRow',btn(el('span','row',icon('logOut'),t('revokeOthers')),async()=>{
      if(!confirm(t('sure')))return;
      await O.api('/auth/sessions/revoke-others',{});toast(t('done'));paintSessions();
    },'v2btnDanger')));
    sessBox.replaceChildren(...kids);
  };
  paintSessions().catch(()=>{});
  body.append(card(t('activeSessions'),'device',sessBox));

  /* login history */
  const evBox=el('div','col',el('div','v2hint','…'));
  O.api('/auth/login-events').then(rows=>{
    rows=Array.isArray(rows)?rows:[];
    if(!evBox.isConnected)return;
    evBox.replaceChildren(...(rows.length?rows.map(x=>el('div','v2row',icon(isPhone(x.device)?'smartphone':'monitor'),
      el('div','grow',el('div','v2label cut',x.device||t('unknownDevice')),
        el('div','v2hint',[x.ip||'',fmtDate(x.at)].filter(Boolean).join(' · '))))):[el('div','v2hint',t('noEvents'))]));
  }).catch(()=>{if(evBox.isConnected)evBox.replaceChildren(el('div','v2hint',t('error')))});
  body.append(card(t('loginEvents'),'clock',evBox));

  /* PIN + password */
  const pinActs=el('div','v2rowAct');
  if(hasPin()){
    pinActs.append(
      btn(el('span','row',icon('lock'),t('lockNow')),()=>lockNow(),'primary'),
      btn(el('span','row',icon('key'),t('changePin')),changePin,'v2btnGhost'),
      btn(el('span','row',icon('trash'),t('removePin')),removePin,'v2btnDanger'));
  }else{
    pinActs.append(btn(el('span','row',icon('lock'),t('setPin')),setPin,'primary'));
  }
  body.append(el('div','v2grid2',
    card(t('pinLock'),'lock',pinActs),
    card(t('password'),'key',el('div','v2rowAct',btn(el('span','row',icon('key'),t('newPassword')),changePassword,'v2btnGhost')))));
}

/* ---------- About tab ---------- */
function tabAbout(body){
  body.append(card(t('about'),'info',
    el('div','v2big',el('div','v2bigAv',icon('chat')),el('div','grow',el('div','idName','Chatly'),el('div','v2hint','v'+VERSION+' · '+t('tag')))),
    row(t('language'),null,langPick()),
    el('div','v2rowAct',
      btn(el('span','row',icon('refresh'),t('checkUpdate')),()=>checkUpdate(false),'v2btnGhost'),
      btn(el('span','row',icon('sparkles'),t('whatsNew')),async()=>{const v=remoteVersion||await O.api('/version');changelogSheet(v.changelog)},'v2btnGhost')),
    el('div','v2desc',t('dev'))));
}

/* ============================================================
   RENDER + NAV OVERRIDES
============================================================ */
window.render=function render(){
  try{
    if(view==='vault')return renderVault();
    if(view==='channels')return renderChannels();
    if(view==='settings')return renderSettings();
    if(view==='friends'||view==='requests')return renderPeople(view);
  }catch(e){try{console.error(e)}catch{};$('page').replaceChildren(el('div','v2empty',t('error')));return}
  return O.render();
};
window.go=function go(v){
  try{if(botOpen)closeBot()}catch{}
  view=v;$('app').dataset.view=v;
  if(v==='channels')V2.channelsLoaded=false;
  if(v==='vault')V2.vaultLoaded=false;
  for(const [id,n] of [['navChats','chats'],['callsBtn','calls'],['navChannels','channels'],['people','friends'],['reqs','requests'],['navVault','vault'],['gear','settings'],['bell','notifs']]){
    const b=$(id);if(b)b.classList.toggle('on-btn',n===v);
  }
  render();
};

/* ============================================================
   CHATLY ID DEEP LINK  (/id/:username)
============================================================ */
async function resolvePendingId(name){
  if(!me?.username)return;
  const id=String(name||V2.pendingId||'').toLowerCase().trim();
  if(!id)return;
  if(!name){
    V2.pendingId=null;
    try{window.history?.replaceState?.call(window.history,null,'','/app')}catch{}
  }
  let rows;
  try{rows=await O.api('/chat/directory?q='+encodeURIComponent(id))}catch{return}
  const u=(Array.isArray(rows)?rows:[]).find(x=>String(x.username||'').toLowerCase()===id);
  if(!u){toast(t('idNotFound'));return}
  const link=location.origin+'/id/'+u.username;
  const kids=[];
  kids.push(el('div','v2big',avatar(u.name||u.username,false,u.username),
    el('div','grow',el('div','idName',u.name||u.username),el('div','idHandle','@'+u.username),el('div','v2hint',t('idTitle')))));
  const acts=el('div','v2rowAct');
  if(u.state==='friend'){
    acts.append(btn(el('span','row',icon('chat'),t('message')),()=>{dlg.close();open(u.username,u.name||u.username).catch(fail)},'primary'));
  }else if(u.state==='incoming'){
    acts.append(btn(el('span','row',icon('check'),t('accept')),async()=>{await relate(u.username,'accept');dlg.close();toast(t('done'))},'primary'));
  }else if(u.state==='sent'){
    acts.append(el('span','v2badge warn',t('requested')));
  }else{
    acts.append(btn(el('span','row',icon('userPlus'),t('addFriend')),async()=>{await relate(u.username,'add');dlg.close();toast(t('done'))},'primary'));
  }
  acts.append(btn(el('span','row',icon('copy'),t('idLink')),()=>copyText(link),'v2btnGhost'));
  kids.push(acts);
  sheet('idTitle',...kids);
  dlg.classList.add('v2wide');
}

/* exports for 05 / other parts */
U.resolvePendingId=resolvePendingId;
U.loadVault=loadVault;
U.paintVaultList=paintVaultList;
U.renderSettings=renderSettings;
U.renderVault=renderVault;
U.renderChannels=renderChannels;
U.renderPeople=renderPeople;
})();


/* ==================== 05_init.js ==================== */
/* Chatly v2 — init: settings bootstrap, splash, nav, footer tools, handlers, WebSocket, app-ready */
(()=>{
'use strict';
const {O,V2,loadLocalS,v2Apply,loadSettingsOnce,adoptServerSettings,readable}=window.__v2i;
const U=window.__v2u||{};

/* ---------------- 1. settings (local first, applied immediately) ---------------- */
try{V2.s=loadLocalS();v2Apply()}catch(e){try{console.error(e)}catch{}}
/* in readable delivery mode the legacy key-vault prompt is irrelevant: auto-dismiss it if the base boot opened it before v2.js loaded */
try{
  const kbObs=new MutationObserver(()=>{
    try{
      if(!readable()||!dlg||!dlg.open)return;
      if(dlg.querySelector('input[type=password]')&&dlg.textContent.includes(t('keyboxLater'))){
        if(typeof kbSheetOpen!=='undefined'){try{kbSheetOpen=false}catch{}}
        dlg.close();
      }
    }catch{}
  });
  kbObs.observe(dlg,{childList:true});
}catch{}
try{dark.onchange=()=>v2Apply()}catch{}
try{matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>v2Apply())}catch{}
try{navigator.connection?.addEventListener?.('change',()=>v2Apply())}catch{}

/* ---------------- 2. splash screen ---------------- */
let spHidden=false,spEl=null;
function hideSplash(){
  if(spHidden)return;spHidden=true;
  if(spEl)spEl.classList.add('hide');
  setTimeout(()=>{try{spEl?.remove()}catch{}},800);
}
try{
  spEl=el('div');
  spEl.id='v2splash';
  spEl.append(el('div','v2spIn',
    el('div','v2spLogo',icon('chat')),
    el('div','v2spName','Chatly'),
    el('div','v2spTag',t('tag')),
    el('div','v2spBar',el('i'))));
  document.body.append(spEl);
  const vis=()=>{try{if(!$('app').hidden||!$('auth').hidden)hideSplash()}catch{}};
  try{
    const mo=new MutationObserver(vis);
    mo.observe($('app'),{attributes:true,attributeFilter:['hidden']});
    mo.observe($('auth'),{attributes:true,attributeFilter:['hidden']});
  }catch{}
  vis();
  setTimeout(hideSplash,3500);
}catch(e){try{console.error(e)}catch{}}

/* ---------------- 3. navigation & aside injection ---------------- */
try{
  const nav=document.querySelector('#app nav');
  const calls=$('callsBtn');
  const mkNav=(id,ic,label,v)=>{
    const b=el('button');b.id=id;b.type='button';b.title=label;b.setAttribute('aria-label',label);
    b.append(icon(ic));b.onclick=()=>go(v);return b;
  };
  if(nav&&calls&&!$('navChannels'))calls.after(mkNav('navChannels','megaphone',t('channels'),'channels'),mkNav('navVault','shield',t('vault'),'vault'));
  const statuses=$('statuses');
  if(statuses&&!$('inboxChips')){
    const chips=el('div');chips.id='inboxChips';
    statuses.before(chips);
  }
}catch(e){try{console.error(e)}catch{}}

/* ---------------- 4. footer tools (icons, poll button, file accept) ---------------- */
try{
  const sb=$('schedBtn');
  if(sb){sb.textContent='';sb.append(icon('clock'));sb.title=t('schedule');sb.setAttribute('aria-label',t('schedule'))}
  const si=$('silentBtn');
  if(si){si.textContent='';si.append(icon('moon'));si.title=t('silent');si.setAttribute('aria-label',t('silent'))}
  const snd=$('send');
  if(snd){snd.title=t('send');snd.setAttribute('aria-label',t('send'))}
  const foot=$('foot');
  if(foot&&!$('v2poll')){
    const pb=el('button','tool');pb.id='v2poll';pb.type='button';pb.title=t('pollNew');pb.setAttribute('aria-label',pb.title);pb.append(icon('poll'));
    pb.onclick=()=>{try{featureCompose('poll')}catch(e){fail(e)}};
    const sch=$('schedBtn');
    if(sch&&sch.parentNode===foot)sch.before(pb);else foot.append(pb);
  }
  const pick=$('pick');
  if(pick)pick.accept='image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.zip';
}catch(e){try{console.error(e)}catch{}}

/* ---------------- 5. rebind handlers to the v2 layer ---------------- */
try{
  const pick=$('pick');
  const on=(id,fn)=>{const b=$(id);if(b)b.onclick=fn};
  on('send',()=>sendNow());
  on('mic',()=>record().catch(fail));
  if(pick)pick.onchange=async()=>{
    const fs=[...pick.files];pick.value='';
    if(fs.length){try{await U.handlePick(fs)}catch(e){fail(e)}}
  };
  on('attach',()=>pick?.click());
  on('more',U.moreMenu);
  on('emojiBtn',toggleEmoji);
  on('schedBtn',scheduleSheet);
  on('newGroup',()=>newGroup().catch(fail));
  on('search',draw);
  on('gear',()=>go('settings'));
  on('meBtn',()=>go('settings'));
  on('people',()=>go('friends'));
  on('compose',()=>go('friends'));
  on('reqs',()=>go('requests'));
  on('navChats',()=>go('chats'));
  on('callsBtn',()=>go('calls'));
  on('bell',()=>go('notifs'));
}catch(e){try{console.error(e)}catch{}}

/* ---------------- 6. WebSocket intercept (new event types never reach the legacy handler) ---------------- */
const OUR_WS=new Set(['poll','settings','vault','folders','join']);
function onOurWs(d){
  if(!d)return;
  if(d.type==='poll'){
    const cid=seqToCid.get(d.seq),msg=cid&&msgByCid.get(cid);
    if(msg){msg.poll=d.poll;if(cid)repaint(cid)}
    return;
  }
  if(d.type==='settings'){
    O.api('/chat/settings').then(r=>{if(r?.settings)adoptServerSettings(r.settings)}).catch(()=>{});
    return;
  }
  if(d.type==='vault'){
    V2.vaultLoaded=false;
    if(view==='vault')U.loadVault?.(true).catch(()=>{});
    return;
  }
  if(d.type==='folders'){
    U.loadFolders?.(true).then(()=>{if(view==='settings'&&V2.stab==='folders'&&!dlg.open)render()}).catch(()=>{});
    return;
  }
  if(d.type==='join'){
    if(d.requested)toast(t('joinRequest'));
    else if(d.joined)toast(t('joinedChannel'));
    else if(d.denied)toast(t('joinDenied'));
    else if(d.pending)toast(t('joinRequested'));
    V2.channelsLoaded=false;
    try{refresh();friends()}catch{}
    if(view==='channels')U.loadChannels?.(true).catch(()=>{});
  }
}
function wrapSock(sock){
  if(!sock||sock.__v2wrapped)return;
  sock.__v2wrapped=true;
  const base=sock.onmessage;
  sock.onmessage=e=>{
    let d=null;
    try{d=JSON.parse(e.data)}catch{}
    if(d&&typeof d.type==='string'&&OUR_WS.has(d.type)){
      try{onOurWs(d)}catch(err){try{console.error(err)}catch{}}
      return;
    }
    if(typeof base==='function')base.call(sock,e);
  };
}
const origConnect=O.connect;
window.connect=function connect(){
  origConnect();
  wrapSock(ws);
};
try{if(typeof ws!=='undefined')wrapSock(ws)}catch{}

/* ---------------- 7. app-ready bootstrap (settings sync, folders, deep link) ---------------- */
let started=false;
async function onAppReady(){
  if(started)return;
  try{if($('app').hidden||!me?.username)return}catch{return}
  started=true;V2.ready=true;
  try{await loadSettingsOnce(true)}catch{}
  try{U.loadFolders?.(true).catch(()=>{})}catch{}
  try{if(view==='vault')U.loadVault?.(true).catch(()=>{})}catch{}
  try{refresh()}catch{}
  try{if(V2.pendingId&&typeof U.resolvePendingId==='function')U.resolvePendingId().catch(()=>{})}catch{}
}
try{
  const chk=()=>{onAppReady().catch(()=>{})};
  try{
    const mo=new MutationObserver(chk);
    mo.observe($('app'),{attributes:true,attributeFilter:['hidden','data-view']});
  }catch{}
  const tick=setInterval(()=>{if(V2.ready){clearInterval(tick);return}chk()},600);
  setTimeout(()=>clearInterval(tick),60000);
  chk();
}catch(e){try{console.error(e)}catch{}}

/* ---------------- 8. wrap boot() for later re-boots (avatar change, account switch…) ---------------- */
const origBoot=O.boot;
window.boot=async function boot(){
  const r=await origBoot();
  try{
    if(me?.username){started=false;V2.ready=false;await onAppReady()}
  }catch(e){try{console.error(e)}catch{}}
  return r;
};
})();

