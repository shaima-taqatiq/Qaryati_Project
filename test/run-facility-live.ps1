# PowerShell 7. Run after npm run build; PgBin points to portable PostgreSQL.
param([Parameter(Mandatory)][string]$PgBin)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$init = (Resolve-Path (Join-Path $PgBin 'initdb.exe')).Path
$ctl = (Resolve-Path (Join-Path $PgBin 'pg_ctl.exe')).Path
$dir = (New-Item -ItemType Directory -Path (Join-Path $root ('.facility-live-' + [guid]::NewGuid().ToString('N')))).FullName
$data = Join-Path $dir 'data'
$pwfile = Join-Path $dir 'init-password'
Push-Location $root
try {
  $env:DB_PASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $env:JWT_SECRET = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
  $env:DB_USERNAME = 'facility_fixture'
  $env:DB_HOST = '127.0.0.1'
  $env:DB_DATABASE = 'facility_live_test'
  $env:TEST_DB_NAME = 'facility_geography_test'
  $env:FACILITY_LIVE_DATA = $data
  $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $socket.Start()
  $env:DB_PORT = [string]$socket.LocalEndpoint.Port
  $socket.Stop()
  [IO.File]::WriteAllText($pwfile, $env:DB_PASSWORD)
  & $init -D $data -U $env:DB_USERNAME --auth=scram-sha-256 --encoding=UTF8 --locale=C "--pwfile=$pwfile"
  if ($LASTEXITCODE) { throw 'initdb failed' }
  Remove-Item -LiteralPath $pwfile
  & $ctl -D $data -l (Join-Path $dir 'postgres.log') -o "-h 127.0.0.1 -p $env:DB_PORT" -w start
  if ($LASTEXITCODE) { throw 'PostgreSQL startup failed' }
  node test/facility-live.cjs
  if ($LASTEXITCODE) { throw 'Live checks failed' }
  node --experimental-vm-modules node_modules/jest/bin/jest.js --config test/jest-geography.json --runInBand
  if ($LASTEXITCODE) { throw 'Geography regressions failed' }
  $env:DB_DATABASE = 'facility_village_test'
  node --experimental-vm-modules node_modules/jest/bin/jest.js --config test/jest-e2e.json --runInBand village
  if ($LASTEXITCODE) { throw 'Village regressions failed' }
} finally {
  Pop-Location
  if (Test-Path (Join-Path $data 'postmaster.pid')) {
    & $ctl -D $data -m fast -w stop
    if ($LASTEXITCODE) { throw 'Could not confirm PostgreSQL stopped' }
  }
  $owned = (Resolve-Path -LiteralPath $dir).Path
  if ((Split-Path $owned -Parent) -ne $root -or (Split-Path $owned -Leaf) -notmatch '^\.facility-live-[0-9a-f]{32}$') {
    throw 'Unexpected cleanup path'
  }
  Remove-Item -LiteralPath $owned -Recurse -Force
  Write-Output 'Disposable cluster removed.'
}
