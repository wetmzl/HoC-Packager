import test from 'node:test';
import assert from 'node:assert/strict';
import {validate} from './pack.mjs';
import {checkPath} from './mods.mjs';

const sample = {id:'sample.pack',version:'1.0.0',author:'Author',name:'星光',statement:'',skip:true,hideManual:false,manage:true,quiet:true,noAuto:true,windows:true,android:true,core:'core',output:'output',mods:['a.hocpkg']};

test('build_id',()=>{
  const {buildId,key,pack} = validate(sample);
  assert.equal(buildId,'pack|sample.pack|1.0.0|星光');
  assert.equal(key,validate({...sample,version:'2.0.0',name:'New'}).key);
  assert.notEqual(key,validate({...sample,id:'else'}).key);
  assert.equal(pack.mods,undefined);
  assert.deepEqual(validate({...sample,quiet:false}).pack.noAuto,true);
  assert.equal(validate({...sample,noAuto:false}).pack.quiet,true);
});
test('fields',()=>{
  for (const change of [{id:'../bad'},{name:'a|b'},{name:'a$b'},{name:' '},{version:'../1'},{mods:[]},{author:''},{skip:1},{quiet:null},{windows:false,android:false},{name:'a'.repeat(48),id:'x'.repeat(40)},{statement:'x'.repeat(2001)}])
    assert.throws(()=>validate({...sample,...change}));
});
test('paths',()=>{
  assert.equal(checkPath('media/voice_1.ogg'),'media/voice_1.ogg');
  for (const path of ['','../escape','/abc','a//b','a/./b','C:/foo','abc:foo','a\\b','nul','a/con.png','abc.','%2e%2e']) assert.throws(()=>checkPath(path));
});
