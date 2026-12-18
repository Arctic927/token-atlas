import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { X509Certificate } from 'node:crypto';
import { createSecureContext } from 'node:tls';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';

const run = promisify(execFile);

// Make a server-only certificate in memory. No root certificate, trust-store
// changes, shell interpolation of user data or temporary unprotected key files.
export async function issueCertificate(address) {
  if (!isIPv4(address)) throw new Error('address');
  if (process.platform === 'win32') {
    const script = [
      "$ErrorActionPreference='Stop'",
      "Add-Type -AssemblyName System.Security",
      "$key = [Security.Cryptography.RSA]::Create(2048)",
      "$req = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Token Atlas', $key, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)",
      "$alt = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()",
      "$alt.AddIpAddress([Net.IPAddress]::Parse($env:ATLAS_IP))",
      "$req.CertificateExtensions.Add($alt.Build())",
      "$req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))",
      "$eku = [Security.Cryptography.OidCollection]::new()",
      "$null = $eku.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))",
      "$req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku,$false))",
      "$cert = $req.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddDays(360))",
      "[Convert]::ToBase64String($cert.RawData)",
      "[Convert]::ToBase64String($cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx,''))"
    ].join('\n');
    const {stdout} = await run(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',script],
      {env: {...process.env, ATLAS_IP:address}, windowsHide:true, timeout:20000});
    const [cert,pfx] = stdout.trim().split(/\s+/);
    return {cert,pfx};
  }
  const {stdout} = await run('openssl', ['req','-x509','-newkey','rsa:2048','-sha256','-nodes',
    '-days','360','-subj','/CN=Token Atlas','-addext','subjectAltName=IP:' + address,
    '-addext','basicConstraints=critical,CA:FALSE','-addext','extendedKeyUsage=serverAuth',
    '-keyout','-','-out','-'], { timeout:20000 });
  const key = stdout.match(/-----BEGIN (?:RSA )?PRIVATE KEY-----[^-]+-----END (?:RSA )?PRIVATE KEY-----/)?.[0];
  const cert = new X509Certificate(stdout).raw.toString('base64');
  return {key,cert};
}

export function credentials(identity, ip) {
  const certificate = new X509Certificate(Buffer.from(identity.cert,'base64'));
  if (!certificate.checkIP(ip) || Date.parse(certificate.validTo) <= Date.now()) throw new Error('certificate');
  const options = identity.pfx ? {pfx: Buffer.from(identity.pfx,'base64'),passphrase:''} :
    {cert:certificate.toString(), key:identity.key};
  createSecureContext(options);
  return { options, fingerprint:certificate.fingerprint256 };
}
