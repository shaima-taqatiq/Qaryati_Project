const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {assertPrivateDirectory}=require('../../scripts/local-runtime/runtime.cjs');
function owned(action){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qaryati-acl-'));
 try{action(directory);}finally{const real=fs.realpathSync(directory);assert.equal(path.dirname(real).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert(path.basename(real).startsWith('qaryati-acl-'));fs.rmSync(real,{recursive:true});}
}
void test('native ACL check accepts a protected current-user-only directory',()=>owned(directory=>{
 const identity=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'],{encoding:'utf8',windowsHide:true});assert.equal(identity.status,0);const sid=identity.stdout.trim();assert.match(sid,/^S-1-5-\d+(?:-\d+)+$/);
 const narrowed=spawnSync('icacls.exe',[directory,'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F'],{windowsHide:true,stdio:'ignore'});assert.equal(narrowed.status,0);assert.doesNotThrow(()=>assertPrivateDirectory(directory));
}));
void test('native ACL check rejects inherited directory permissions without changing them',()=>owned(directory=>{
 const before=spawnSync('icacls.exe',[directory],{windowsHide:true,encoding:'utf8'});assert.equal(before.status,0);assert.throws(()=>assertPrivateDirectory(directory));const after=spawnSync('icacls.exe',[directory],{windowsHide:true,encoding:'utf8'});assert.equal(after.status,0);assert.equal(after.stdout,before.stdout);
}));
