# Gerar AAB Android para a Play Store

Este projeto gera o AAB localmente pelo Gradle. A configuracao de assinatura fica no `.env` local e o keystore de upload fica na raiz do repositorio.

## Antes de gerar

- Mantenha `upload-keystore.jks` e `upload_certificate.pem` na raiz do projeto.
- O `.env` e os arquivos de chave sao ignorados pelo Git. Nao os adicione ao controle de versao.
- Antes de cada nova publicacao, escolha um `versionCode` ainda nao usado no Google Play e atualize-o em `app.json` e `android/app/build.gradle`. Atualmente, ambos estao em `13`.
- A senha e o alias do keystore devem continuar correspondendo ao certificado de upload registrado para o app no Google Play.

## Gerar o bundle

No PowerShell, na raiz do projeto, carregue o `.env` e execute o Gradle na mesma sessao:

```powershell
Get-Content .env | ForEach-Object {
    if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
        [Environment]::SetEnvironmentVariable($matches[1], $matches[2], 'Process')
    }
}

$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$env:ANDROID_UPLOAD_KEYSTORE = (Resolve-Path -LiteralPath $env:ANDROID_UPLOAD_KEYSTORE).Path

.\android\gradlew.bat -p android bundleRelease
```

O arquivo gerado fica em:

```text
android/app/build/outputs/bundle/release/app-release.aab
```

## Validar assinatura

```powershell
jarsigner -verify android/app/build/outputs/bundle/release/app-release.aab
keytool -printcert -jarfile android/app/build/outputs/bundle/release/app-release.aab
keytool -printcert -file upload_certificate.pem
```

O comando `jarsigner` deve informar `jar verified`. Compare o SHA1 do certificado do AAB com o SHA1 de `upload_certificate.pem` para confirmar que o bundle foi assinado com a chave de upload esperada.

## Seguranca

O `.env` contem credenciais de assinatura em texto simples. Mantenha-o apenas localmente, nao o compartilhe e nunca o envie ao Git. Nao remova nem substitua o keystore sem confirmar que a nova chave esta registrada como chave de upload no Google Play Console.
