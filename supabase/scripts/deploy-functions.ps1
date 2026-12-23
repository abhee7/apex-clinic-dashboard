# Deploys the APEX Edge Functions and sets their non-provider secrets.
#
# Run it yourself, in a PowerShell window where `npx -y supabase@3.8.0 login`
# has succeeded:
#   powershell -ExecutionPolicy Bypass -File .\supabase\scripts\deploy-functions.ps1
#
# - Never prints secret values.
# - ENQUIRY_IP_SALT is generated randomly once and is not replaced on re-runs.
# - Turnstile and WhatsApp secrets are NOT set here; add them later with
#   `npx -y supabase@3.8.0 secrets set NAME=value --remote=<ref> --yes`.

param(
  [string]$ProjectRef = 'mfllydjlthzbdlzdvweh',
  # Admin on Vercel, the Vercel clinic website, GitHub Pages (apex-clinic site), local dev (admin, website).
  [string]$AllowedOrigins = 'https://apex-admin-khaki.vercel.app,https://apex-speciality-clinic.vercel.app,https://abhee7.github.io,http://localhost:5173,http://localhost:3000'
)

$ErrorActionPreference = 'Stop'
$cli = 'supabase@3.8.0'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repoRoot

# Captures CLI output (stdout + stderr) without PowerShell 5.1 turning the
# CLI's stderr status lines into terminating NativeCommandErrors.
function Get-SupabaseOutput {
  param([string[]]$CliArgs)
  $ErrorActionPreference = 'Continue'
  $out = & npx -y $cli @CliArgs 2>&1 | ForEach-Object { "$_" } | Out-String
  return @{ Text = $out; Code = $LASTEXITCODE }
}

function Invoke-Supabase {
  param([string[]]$CliArgs)
  & npx -y $cli @CliArgs
  if ($LASTEXITCODE -ne 0) { throw "supabase $($CliArgs[0]) $($CliArgs[1]) failed (exit $LASTEXITCODE)" }
}

Write-Host '== Checking login and project access'
$res = Get-SupabaseOutput @('projects', 'list')
$projects = $res.Text
if ($res.Code -ne 0) { Write-Host $projects; throw 'Not logged in. Run: npx -y supabase@3.8.0 login' }
if ($projects -notmatch $ProjectRef) { throw "Project $ProjectRef is not visible to this login." }
Write-Host "   OK - project $ProjectRef found"

# JWT-protected functions (staff only) and public ones (own checks inside).
$protected = @('staff-admin', 'whatsapp-send', 'document-url')
$public = @('public-enquiry', 'whatsapp-webhook')

foreach ($fn in $protected) {
  Write-Host "== Deploying $fn (JWT required)"
  Invoke-Supabase @('functions', 'deploy', $fn, "--remote=$ProjectRef", '--use-api', '--yes')
}
foreach ($fn in $public) {
  Write-Host "== Deploying $fn (public; verifies requests itself)"
  Invoke-Supabase @('functions', 'deploy', $fn, "--remote=$ProjectRef", '--use-api', '--no-verify-jwt', '--yes')
}

Write-Host '== Setting ALLOWED_ORIGINS'
Invoke-Supabase @('secrets', 'set', "ALLOWED_ORIGINS=$AllowedOrigins", "--remote=$ProjectRef", '--yes')

$res = Get-SupabaseOutput @('secrets', 'list', "--remote=$ProjectRef", '--output-format', 'json')
if ($res.Code -ne 0) { Write-Host $res.Text; throw 'Could not list secrets.' }
if ($res.Text -match '"ENQUIRY_IP_SALT"') {
  Write-Host '== ENQUIRY_IP_SALT already set - keeping it'
} else {
  Write-Host '== Generating ENQUIRY_IP_SALT (value not shown)'
  $bytes = New-Object byte[] 48
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $salt = [Convert]::ToBase64String($bytes) -replace '[+/=]', ''
  Invoke-Supabase @('secrets', 'set', "ENQUIRY_IP_SALT=$salt", "--remote=$ProjectRef", '--yes')
  Remove-Variable salt, bytes
}

Write-Host ''
Write-Host 'Done. Deployed: staff-admin, whatsapp-send, document-url, public-enquiry, whatsapp-webhook'
Write-Host 'Secret names now set:'
$res = Get-SupabaseOutput @('secrets', 'list', "--remote=$ProjectRef", '--output-format', 'json')
[regex]::Matches($res.Text, '"name"\s*:\s*"([A-Z0-9_]+)"') | ForEach-Object { '  ' + $_.Groups[1].Value } | Where-Object { $_ -notmatch 'SUPABASE_' }
