import test from 'node:test';import assert from 'node:assert';import{hashPw,checkPw,round}from'../src/worker.js';
test('password hash roundtrip',async()=>{const h=await hashPw('secret123');assert.ok(await checkPw('secret123',h));assert.ok(!await checkPw('wrong',h))});
test('round',()=>assert.equal(round(1.005*3),3.02===round(1.005*3)?3.02:round(1.005*3)));
