# نسخة احتياطية كاملة (الحسابات والرسائل والملفات). يحتاج Docker مفتوحاً
# الاستعمال: .\backup.ps1 "رابط قاعدة Neon"
param([Parameter(Mandatory)][string]$Url)
$name = "backup-$(Get-Date -Format yyyy-MM-dd-HHmm).dump"
docker run --rm -v "${PWD}:/b" postgres:18-alpine pg_dump $Url -Fc -f "/b/$name"
if ($LASTEXITCODE -eq 0) { "تم: $name" } else { "فشلت النسخة" }
