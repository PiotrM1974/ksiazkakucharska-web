(() => {
  function rank(recipes,dishName,ingredients,searchKey,canonical) {
    const seasoning = new Set(('sol pieprz czarny bialy ziolowy mielony morska kuchenna woda przyprawa przyprawy bazylia oregano '+
      'majeranek tymianek rozmaryn cynamon kurkuma kumin kminek chili chilli ziele angielskie lisc laurowy smaku oraz').split(' '));
    const tokens = value => new Set(searchKey(value).split(/[^a-z0-9]+/).filter(t=>t.length>2 && !seasoning.has(t)));
    const terms = new Map();
    for (const word of ingredients.map(s=>s.trim()).filter(Boolean)) terms.set(canonical(word),word);
    const foods = (terms.size ? [...terms.keys()] : [canonical(dishName)]).map(tokens).filter(s=>s.size);
    const dish = dishName.trim() ? tokens(dishName) : (foods.length===1 ? foods[0] : new Set());
    return recipes.map(recipe=>{
      const title = tokens(recipe.title);
      const products = recipe.ingredients.filter(i=>!i.optional).map(i=>tokens(canonical(i.name))).filter(s=>s.size);
      const hits = foods.filter(f=>products.some(i=>[...f].every(t=>i.has(t)))).length;
      const titleHits = [...dish].filter(t=>title.has(t)).length;
      const score = (dish.size ? 8*titleHits/dish.size : 0) + hits + hits/(products.length||1);
      return {recipe,score};
    }).filter(m=>m.score>0).sort((a,b)=>b.score-a.score || (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0)).slice(0,5);
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = rank; return; }
  const dialog = $('#photo-idea'), status = $('#photo-status'), words = $('#photo-words');
  const results = $('#photo-results'), preview = $('#photo-preview'), video = $('#photo-video');
  const capture = $('#capture-photo');
  let session = 0, jpeg = null;

  const form = $('#photo-search'), mode = document.createElement('p');
  mode.setAttribute('aria-live','polite');
  video.before(mode);
  const remove = document.createElement('button');
  remove.textContent = 'Usuń zdjęcie';
  remove.className = 'secondary-button';
  remove.hidden = true;
  remove.onclick = () => { reset(false); update(); };
  preview.after(remove);
  const dish = document.createElement('input'), label = document.createElement('label');
  dish.id = label.htmlFor = 'photo-dish';
  dish.placeholder = 'Np. deruny';
  dish.maxLength = 100;
  label.textContent = 'Danie';
  words.required = false;
  form.querySelector('label').textContent = 'Składniki po przecinku';
  const hint = document.createElement('p');
  hint.textContent = 'Wpisz danie lub składniki. Wyszukiwanie działa bez internetu i klucza API.';
  form.prepend(hint,label,dish);
  function suggest() {
    results.replaceChildren();
    if (!dish.value.trim() && !words.value.trim()) {
      results.textContent = 'Wpisz nazwę dania lub składniki.';
      dish.focus();
      return;
    }
    const matches = rank(recipes,dish.value,words.value.split(/[,;\n]/),searchKey,value=>pantryMatcher.key(value));
    results.textContent = matches.length ? 'Pasujące przepisy' : 'Podaj główny składnik lub nazwę dania. Same przyprawy nie wystarczą.';
    for (const {recipe} of matches) {
      const button = document.createElement('button');
      button.className = 'match-card';
      const url = recipePhoto(recipe);
      if (url) {
        const image = new Image();
        image.src = url;
        image.alt = '';
        button.append(image);
      }
      button.append(recipe.title+' · '+timeLabel(recipe));
      button.onclick = () => { dialog.close(); openRecipe(recipe.id); };
      results.append(button);
    }
    results.scrollIntoView({block:'nearest'});
  }
  function stopVideo() {
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.srcObject = null;
    capture.hidden = video.hidden = true;
  }
  function reset(clear = true) {
    session++;
    stopVideo();
    if (jpeg) URL.revokeObjectURL(preview.src);
    jpeg = null;
    remove.hidden = preview.hidden = true;
    preview.removeAttribute('src');
    if (clear) dish.value = words.value = results.textContent = '';
    status.textContent = '';
  }
  function update() {
    remove.hidden = !jpeg;
    mode.textContent = 'Zdjęcie zostaje na urządzeniu. Wpisz widoczne składniki, aby znaleźć przepisy.';
    status.textContent = '';
  }
  $('#photo-open').onclick = () => {
    reset();
    dialog.showModal();
    dialog.scrollTop = 0;
    update();
  };
  $('#photo-close').onclick = () => dialog.close();
  dialog.onclose = reset;
  $('#photo-search').onsubmit = event => { event.preventDefault(); suggest(); };
  dish.oninput = words.oninput = () => results.replaceChildren();

  function showPhoto(source, width, height, id) {
    if (!width || !height) throw Error();
    const scale = Math.min(1,1280/Math.max(width,height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width*scale));
    canvas.height = Math.max(1, Math.round(height*scale));
    canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>{
      if (id!==session) return;
      if (!blob) { status.textContent = 'Wybierz inne zdjęcie.'; return; }
      jpeg = blob;
      preview.src = URL.createObjectURL(blob);
      preview.hidden = false;
      update();
      preview.scrollIntoView({block:"nearest"});
    },'image/jpeg',.85);
  }
  $('#choose-photo').onclick = () => { stopVideo(); $('#photo-file').click(); };
  for (const input of [$('#photo-file'),$('#camera-file')]) input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    reset(false);
    const id = session;
    try {
      if (file.size>30*1024*1024) throw Error();
      const bitmap = await createImageBitmap(file);
      try { if (id===session) showPhoto(bitmap,bitmap.width,bitmap.height,id); }
      finally { bitmap.close(); }
    } catch { if (id===session) status.textContent = 'Wybierz inne zdjęcie do 30 MB.'; }
  };
  $('#use-camera').onclick = async () => {
    reset(false);
    if (!navigator.mediaDevices?.getUserMedia) { $('#camera-file').click(); return; }
    const id = session;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if (id!==session) { stream.getTracks().forEach(t=>t.stop()); return; }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (id===session) capture.hidden = false;
    } catch {
      if (id===session) { stopVideo(); status.textContent = 'Aparat niedostępny. Wybierz zdjęcie lub wpisz składniki.'; }
    }
  };
  capture.onclick = () => {
    try { showPhoto(video,video.videoWidth,video.videoHeight,session); }
    catch { status.textContent = 'Nie udało się zrobić zdjęcia. Spróbuj ponownie.'; }
    finally { stopVideo(); }
  };
})();
