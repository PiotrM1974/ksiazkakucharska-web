// Import approved static data only. No account, device database or keys required.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const src=path.resolve(process.argv[2],'data'),dest=path.join(__dirname,'../docs');
function list(file,key){
 const source=fs.readFileSync(path.join(src,file),'utf8').trim();
 const prefix='window.'+key+'=';
 assert.ok(source.startsWith(prefix),file);
 return JSON.parse(source.slice(prefix.length).replace(/;$/,''));
}
function save(file,key,data){
 fs.writeFileSync(path.join(dest,'data',file),'window.'+key+'='+JSON.stringify(data)+';\n');
}
const recipes=list('staged-recipes.js','STAGED_RECIPES');
const steps=list('step-photo-assignments.js','STEP_PHOTO_ASSIGNMENTS');
const known=new Map();
function inspect(file){
 if(known.has(file))return known.get(file);
 assert.match(file,/^(steps|recipes)\/[a-zA-Z0-9._-]+$/);
 let filename=path.join(dest,'assets',file);
 if(!fs.existsSync(filename)) {
   file=file.replace(/\.(jpg|webp)$/i,(_,ext)=>ext==='jpg'?'.webp':'.jpg');
   filename=path.join(dest,'assets',file);
 }
 const bytes=fs.readFileSync(filename);
 let dimensions;
 if(bytes[0]===255) {
    let pos=2;
    while(pos+9<bytes.length && bytes[pos]===255) {
      const type=bytes[pos+1];
      if([192,193,194,195].includes(type)){
        dimensions=bytes.readUInt16BE(pos+7)+'x'+bytes.readUInt16BE(pos+5);
        break;
      }
      pos+=2+bytes.readUInt16BE(pos+2);
    }
 }
 const sha256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
 const result={path:file,sha256,...(dimensions?{dimensions}:{})};
 known.set(file,result);
 return result;
}
for(const step of steps)Object.assign(step,inspect(step.path));
for(const recipe of recipes){
 const cover=recipe.media?.dishPhoto;
 if(!cover?.path)continue;
 const asset=inspect('recipes/'+path.basename(cover.path));
 cover.sha256=asset.sha256;
 cover.path=asset.path;
}
for(const f of ['recipes.js','recipes.json','portion-rules.js','nutrition.js'])fs.copyFileSync(path.join(src,f),path.join(dest,'data',f));
save('staged-recipes.js','STAGED_RECIPES',recipes);
save('step-photo-assignments.js','STEP_PHOTO_ASSIGNMENTS',steps);
console.log(recipes.length,'imported recipes,',steps.length,'frames');
