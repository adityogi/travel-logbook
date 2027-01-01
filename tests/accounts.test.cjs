const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

function accounts(configured = false) {
  const nodes = {}, storage = new Map(), calls = [];
  let identity;
  const context = vm.createContext({
    crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, URLSearchParams,
    localStorage: {getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    $: key => nodes[key] ||= {value:'cloud', reset(){},focus(){},append(el){this.button=el;}},
    nativeApp: { getPlatform:()=> 'android', Plugins: {LogbookIdentity:{choose:async()=>({credential:'example token'})}} },
    window: {}, document: {createElement:()=>({})}, travelProfile:{identify:user=>{identity=user;}},
    fetch:async (url,opts) => {
      calls.push({url,body:JSON.parse(opts.body)});
      return {ok:true,json:async()=>({idToken:'example response',email:'test@example.com',localId:'123'})};
    }
  });
  for (const file of ['crypto','accounts']) {
    let source = readFileSync(join(__dirname,'..','js',file+'.js'),'utf8');
    if (!configured) source = source.replace(/const accountConfig = .*;/, "const accountConfig = {apiKey:'', googleClient:''};");
    vm.runInContext(source,context);
  }
  return {context,nodes,calls,storage,identity:()=>identity};
}

test('device-only login saves an encrypted profile and never sends credentials',async()=>{
  const {context,storage,calls} = accounts();
  const email='profile@example.com', password='a separate test password';
  const account=await context.deviceProfile(email,password,true);
  await account.save({name:'Private preference',picks:['pulse']});
  await assert.rejects(context.deviceProfile(email,'wrong',false));
  await assert.rejects(context.deviceProfile(email,password,true));
  const stored=JSON.stringify([...storage]);
  for (const value of [email,password,'Private preference','pulse']) assert.ok(!stored.includes(value));
  const again=await context.deviceProfile(email,password,false);
  assert.equal(again.preferences.name,'Private preference');
  assert.equal(again.preferences.picks[0],'pulse');
  again.remove();
  assert.equal(storage.size,0);
  assert.equal(calls.length,0);
});

test('configured native Google sign-in validates through Firebase before selecting a profile',async()=>{
  const {nodes,calls,identity,storage} = accounts(true);
  await nodes['#googleLogin'].button.onclick();
  assert.equal(calls.length,1);
  assert.match(calls[0].url,/^https:\/\/identitytoolkit\.googleapis\.com\/v1\/accounts:signInWithIdp/);
  const fields = new URLSearchParams(calls[0].body.postBody);
  assert.equal(fields.get('providerId'),'google.com');
  assert.equal(fields.get('id_token'),'example token');
  assert.equal(identity().uid,'firebase:123');
  assert.equal(storage.size,0);
  nodes['#profileSignOut'].onclick();
  assert.equal(identity(),null);
});
