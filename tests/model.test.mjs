import test from 'node:test';
import assert from 'node:assert/strict';
import {item,decode,encode,totals,profit,MAX_ITEMS} from '../public/assets/model.mjs';
const a={id:'a',name:'Gold coin',category:'Νομίσματα',cost:'85',value:'120',notes:'Manual'};
test('round trip and totals',()=>{const v=item(a,a.id);assert.deepEqual(decode(encode([v])),[v]);assert.deepEqual(totals([v]),{count:1,cost:85,value:120});});
test('sale net profit and loss',()=>{assert.equal(profit({sale:120,buy:85,fee:4,other:5}),25.2);assert.equal(profit({sale:80,buy:85,fee:0,other:5}),-10)});
test('bad numeric values are rejected',()=>{for(const bad of ['',null,false,[],{},-1,Infinity,'0x12','  '])assert.throws(()=>item({...a,cost:bad},a.id));for(const bad of ['',null,false,[],101,-1])assert.throws(()=>profit({sale:3,buy:1,fee:bad,other:0}));});
test('invalid / duplicate / oversized backups fail',()=>{for(const x of ['invalid','{}',encode([a,a]),encode(Array(MAX_ITEMS+1).fill(a)),encode([{...a,category:'bad'}])])assert.throws(()=>decode(x));});
test('markup is retained as data, not interpreted in model',()=>{assert.equal(item({...a,name:'<img onerror=alert(1)>'},a.id).name,'<img onerror=alert(1)>')});
