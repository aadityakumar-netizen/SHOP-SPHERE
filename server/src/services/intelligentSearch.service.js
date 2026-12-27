// A bounded lexical ranker. Prices, stock and active status are always read
// from MongoDB, never from the search metadata. No user queries are cached.
export const SEARCH_CORPUS_LIMIT = 2000;
const groups = [
  ['headphone','headphones','earphone','earphones','earbud','earbuds','headset','headsets'],
  ['keyboard','keyboards'], ['mouse','mice'], ['laptop','laptops','notebook','notebooks'],
  ['speaker','speakers'], ['watch','watches','smartwatch','smartwatches'],
  ['charger','chargers'], ['camera','cameras'], ['monitor','monitors'],
  ['wireless','bluetooth'], ['phone','phones','smartphone','smartphones'],
];
const aliases = new Map(groups.flatMap(group => group.map(word => [word, group])));
const normalize = text => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
const tokens = text => (normalize(text).match(/[\p{L}\p{N}]+/gu) || []).filter(word => word.length <= 40);
export const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Older storefronts escape regex syntax before sending the search/category.
export const legacyLiteral = text => text.replace(/\\([.*+?^${}()|[\]\\])/g, '$1');

// Optimal string alignment, including adjacent transpositions. Only called
// for same-length-ish, bounded words, and only when no exact/alias/prefix hit.
function editDistance(a, b) {
  let prevPrev, prev = Array.from({length:b.length+1}, (_,i)=>i);
  for(let i=1;i<=a.length;i++) {
    const row=[i];
    for(let j=1;j<=b.length;j++) {
      row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]) row[j]=Math.min(row[j],prevPrev[j-2]+1);
    }
    prevPrev=prev; prev=row;
  }
  return prev[b.length];
}

export function rankProducts(rows, search) {
  const terms=[...new Set(tokens(search))];
  if(!terms.length || terms.length>10) return [];
  const postings=new Map();
  const names=new Map();
  for(const product of rows) {
    const id=String(product._id);
    names.set(id,tokens(product.name).join(' '));
    for(const [field,weight] of [[product.name,14],[product.brand,9],[product.category,6],
      [Array.isArray(product.tags)?product.tags.slice(0,20).map(tag=>String(tag).slice(0,80)).join(' '):'',8],
      [String(product.description??'').slice(0,2000),2]]) {
      for(const word of new Set(tokens(String(field??'').slice(0,2000)))) {
        if(!postings.has(word)) postings.set(word,new Map());
        const matches=postings.get(word);
        matches.set(id,Math.max(matches.get(id)||0,weight));
      }
    }
  }
  let results=null;
  for(const term of terms) {
    const scores=new Map();
    const add=(word,multiplier)=>{
      for(const [id,weight] of postings.get(word)||[]) scores.set(id,Math.max(scores.get(id)||0,weight*multiplier));
    };
    add(term,100);
    for(const word of aliases.get(term)||[]) if(word!==term) add(word,65);
    if(term.length>=3) for(const word of postings.keys()) if(word!==term&&word.startsWith(term)) add(word,45);
    if(!scores.size && term.length>=4) {
      const tolerance=term.length>=8?2:1;
      for(const word of postings.keys()) {
        if(Math.abs(word.length-term.length)>tolerance || word.length<3) continue;
        if(editDistance(word,term)<=tolerance) {
          add(word,35);
          for(const alias of aliases.get(word)||[]) if(alias!==word) add(alias,23);
        }
      }
    }
    if(results===null) results=scores;
    else for(const [id,score] of results) {
      if(scores.has(id)) results.set(id,score+scores.get(id));
      else results.delete(id);
    }
    if(!results.size) return [];
  }
  const phrase=tokens(search).join(' ');
  return [...results].map(([id,score])=>[id,score+((' '+names.get(id)+' ').includes(' '+phrase+' ')?800:0)])
    .sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:a[0]>b[0]?1:0)).map(([id])=>id);
}
