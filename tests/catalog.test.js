const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.join(__dirname,'../docs');
const data={window:{}};
for(const name of ['recipes','staged-recipes','step-photo-assignments']){
  vm.runInNewContext(fs.readFileSync(path.join(root,'data',name+'.js'),'utf8'),data);
}
const {COOKBOOK_RECIPES:basic,STAGED_RECIPES:extra,STEP_PHOTO_ASSIGNMENTS:frames}=data.window;
const catalog=[...basic,...extra];
test('Katalog zawiera wszystkie przepisy bez powtórzonych identyfikatorów',()=>{
  assert.equal(catalog.length,541);
  assert.equal(new Set(catalog.map(x=>x.id)).size,catalog.length);
  assert.deepEqual(JSON.parse(JSON.stringify(basic)),require('../docs/data/recipes.json'));
});
test('Wszystkie okładki i galerie mają pliki z właściwymi sumami SHA-256',()=>{
  const hashes=new Map();
  function verify(file,expected){
    assert.match(file,/^(steps|recipes)\/[a-zA-Z0-9._-]+$/);
    if(!hashes.has(file)){
      const buffer=fs.readFileSync(path.join(root,'assets',file));
      assert.ok(buffer.length>0);
      assert.ok(({255:/\.jpe?g$/i,137:/\.png$/i,82:/\.webp$/i})[buffer[0]]?.test(file),file);
      hashes.set(file,crypto.createHash('sha256').update(buffer).digest('hex'));
    }
    if(expected) assert.equal(hashes.get(file),expected.toLowerCase(),file);
  }
  for(const r of basic)verify(r.mediaSources.find(m=>m.localPath).localPath);
  for(const r of extra)verify(r.media.dishPhoto.path,r.media.dishPhoto.sha256);
  const ids=new Set(catalog.map(x=>x.id));
  for(const f of frames){
    assert.ok(ids.has(f.recipeId),f.recipeId);
    verify(f.path,f.sha256);
  }
  assert.equal(frames.length,5276);
  assert.equal(new Set(frames.map(f=>[f.recipeId,f.deviceKind,f.variantId,f.stepIndex].join('|'))).size,2754);
});
test('Aplikacja nie wysyła zdjęć do zewnętrznych usług',()=>{
  assert.doesNotMatch(fs.readFileSync(path.join(root,'photo.js'),'utf8'),/fetch\(|XMLHttpRequest|sendBeacon/);
});

test('Panel zdjęć i wyszukiwania odwołuje się do istniejących elementów strony',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const js=fs.readFileSync(path.join(root,'photo.js'),'utf8');
  const ids=[...js.matchAll(/\$\('#([\w-]+)'\)/g)].map(m=>m[1]);
  assert.ok(ids.includes('photo-open'));
  for(const id of ids) assert.ok(html.includes('id="'+id+'"'),id);
});
