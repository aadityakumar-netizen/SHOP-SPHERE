import test from 'node:test';
import assert from 'node:assert/strict';
import { rankProducts, escapeRegex, legacyLiteral } from '../src/services/intelligentSearch.service.js';

const rows=[
  {_id:'1',name:'PulsePro Wireless Headphones',category:'Audio',description:'Noise cancellation with music'},
  {_id:'2',name:'SonicWave Earbuds',category:'Audio',description:'Bluetooth with compact case'},
  {_id:'3',name:'Gaming Keyboard',category:'Accessories',description:'RGB mechanical keyboard'},
  {_id:'4',name:'Wireless Mouse',category:'Accessories',description:'Gaming mouse'},
  {_id:'5',name:'Portable Monitor',category:'Electronics',description:'Works with keyboard and headphones'},
];
test('exact product name beats a description-only mention, synonyms broaden results',()=>{
  const ids=rankProducts(rows,'headphones');
  assert.equal(ids[0],'1');assert.ok(ids.includes('2'));assert.ok(ids.includes('5'));
});
test('misspellings, transpositions and prefix search work with multiple terms',()=>{
  assert.equal(rankProducts(rows,'headphons')[0],'1');
  assert.equal(rankProducts(rows,'keybaord')[0],'3');
  assert.equal(rankProducts(rows,'gaming keyb')[0],'3');
  assert.equal(rankProducts(rows,'wireless headphones')[0],'1');
});
test('tokens must all match; punctuation, unrelated queries and excessive tokens do not match everything',()=>{
  for(const q of ['.*','[','notoncatalog','gaming headphones','a b c d e f g h i j k']) assert.deepEqual(rankProducts(rows,q),[]);
});
test('brand and tags and Unicode normalization participate in ranking',()=>{
  assert.deepEqual(rankProducts([{_id:'a',name:'Device',brand:'Café',tags:['Travel']}],'cafe travel'),['a']);
});
test('ties deterministic; older clients can safely send literal escaped regex characters',()=>{
  assert.deepEqual(rankProducts([{_id:'b',name:'Camera'},{_id:'a',name:'Camera'}],'camera'),['a','b']);
  for(const value of ['.*','[abc]','C++','foo\\bar','(a+)+']) {
    assert.equal(legacyLiteral(escapeRegex(value)),value);
    assert.ok(new RegExp('^'+escapeRegex(value)+'$','i').test(value));
  }
});
