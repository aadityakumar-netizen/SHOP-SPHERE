import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountReturnPath, validateAccountForm, accountErrorMessage, memberSince, accountInitials } from '../src/utils/accountPresentation.js';

const valid = {name:' Test Shopper ', email:' shopper@example.invalid ', password:'fixture-only',confirmPassword:'fixture-only'};
test('account forms accept backend-compatible valid input',()=>assert.deepEqual(validateAccountForm(valid,true),{}));
test('registration validates trimmed name, email, password and confirmation',()=>assert.deepEqual(Object.keys(validateAccountForm({name:' ',email:'invalid',password:'12',confirmPassword:'13'},true)),['name','email','password','confirmPassword']));
test('registration rejects names above model maximum',()=>assert.ok(validateAccountForm({...valid,name:'a'.repeat(61)},true).name));
test('login does not enforce new registration password rules',()=>assert.deepEqual(validateAccountForm({...valid,password:'x'},false),{}));
test('registration rejects mismatched confirmation but not significant password whitespace',()=>{assert.equal(validateAccountForm({...valid,password:' pass ',confirmPassword:' pass '},true).password,undefined);assert.ok(validateAccountForm({...valid,confirmPassword:'different'},true).confirmPassword);});
test('auth redirects preserve verified internal protected destination and query',()=>assert.equal(accountReturnPath({pathname:'/checkout',search:'?step=1',hash:'#delivery'}),'/checkout?step=1#delivery'));
test('auth redirects do not accept outside or arbitrary paths',()=>{for(const path of ['//evil.invalid','https://evil.invalid','/\\evil.invalid','/register','/orders/invalid','/checkout/elsewhere','/login'])assert.equal(accountReturnPath({pathname:path}),'/profile');});
test('auth redirects preserve order id',()=>assert.equal(accountReturnPath({pathname:'/orders/12345678901234567890abcd'}),'/orders/12345678901234567890abcd'));
test('safe error messages handle credential, conflict and rate-limit responses',()=>{assert.match(accountErrorMessage({status:401}),/Invalid/);assert.match(accountErrorMessage({status:409},true),/already exists/);assert.match(accountErrorMessage({status:429}),/Too many/);});
test('unknown/raw response errors do not expose internals',()=>assert.doesNotMatch(accountErrorMessage({status:503,message:'secret fixture'}),/secret fixture/));
test('profile handles missing and invalid dates and Unicode initials',()=>{assert.equal(memberSince('not a date'),'Not available');assert.equal(memberSince(null),'Not available');assert.equal(accountInitials('  Aditya Kumar '),'AK');assert.equal(accountInitials(''),'S');});
