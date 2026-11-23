# Run after npm run build. PgBin must contain initdb and pg_ctl.
param([Parameter(Mandatory)][string]$PgBin)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$init = (Resolve-Path (Join-Path $PgBin 'initdb.exe')).Path
$ctl = (Resolve-Path (Join-Path $PgBin 'pg_ctl.exe')).Path
$dir = (New-Item -ItemType Directory -Path (Join-Path $root ('.geo-live-' + [guid]::NewGuid().ToString('N')))).FullName
$data = Join-Path $dir 'data'
$pwfile = Join-Path $dir 'init-password'
$started = $false
Push-Location $root
try {
  # This script runs in its own PowerShell process. No persistent environment settings.
  $env:DB_PASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $env:DB_USERNAME = 'geo_fixture'
  $env:DB_HOST = '127.0.0.1'
  $env:DB_DATABASE = 'geo_live_test'
  $env:TEST_DB_NAME = 'geo_regression_test'
  $env:GEO_LIVE_DATA = $data
  $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $socket.Start()
  $env:DB_PORT = [string]$socket.LocalEndpoint.Port
  $socket.Stop()
  [IO.File]::WriteAllText($pwfile, $env:DB_PASSWORD)
  & $init -D $data -U $env:DB_USERNAME --auth=scram-sha-256 --encoding=UTF8 --locale=C "--pwfile=$pwfile"
  if ($LASTEXITCODE) { throw 'Disposable cluster initialization failed' }
  Remove-Item -LiteralPath $pwfile
  & $ctl -D $data -l (Join-Path $dir 'postgres.log') -o "-h 127.0.0.1 -p $env:DB_PORT" -w start
  if ($LASTEXITCODE) { throw 'Disposable cluster startup failed' }
  $started = $true
  node test/geocoding-live.cjs
  if ($LASTEXITCODE) { throw 'Geocoding live verification failed' }
  node --experimental-vm-modules node_modules/jest/bin/jest.js --config test/jest-geography.json --runInBand
  if ($LASTEXITCODE) { throw 'Geography PostgreSQL suite failed' }
} finally {
  Pop-Location
  if ($started -or (Test-Path (Join-Path $data 'postmaster.pid'))) {
    & $ctl -D $data -m fast -w stop
    if ($LASTEXITCODE) { throw 'Could not confirm disposable PostgreSQL stopped' }
  }
  $owned = (Resolve-Path -LiteralPath $dir).Path
  if ((Split-Path $owned -Parent) -ne $root -or (Split-Path $owned -Leaf) -notmatch '^\.geo-live-[0-9a-f]{32}$') {
    throw 'Unexpected cleanup path'
  }
  Remove-Item -Recurse -Force -LiteralPath $owned
  Write-Output 'Disposable PostgreSQL cluster removed.'
}
