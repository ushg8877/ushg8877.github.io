/* Generic private-article reader. No article URL, metadata, or key lives here. */
(() => {
  'use strict';
  const utf8 = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal:true});
  const maxBytes = 24 * 1024 * 1024;
  function normalizeCode(value) {
    const code = String(value).replace(/[\s-]/gu, '').toUpperCase();
    if (!/^[A-F0-9]{32}$/.test(code)) throw Error('Invalid code');
    return code;
  }
  function decode(value, size) {
    if (typeof value !== 'string' || value.length > maxBytes * 2 || !/^[A-Za-z0-9_-]+$/.test(value)) throw Error('Invalid encoding');
    const binary = atob(value.replace(/-/g,'+').replace(/_/g,'/') + '='.repeat((4-value.length%4)%4));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    if (size !== undefined && bytes.length !== size) throw Error('Invalid length');
    return bytes;
  }
  async function locator(code, subtle=globalThis.crypto.subtle) {
    const bytes = await subtle.digest('SHA-256', utf8.encode('kamome-private-locator:v1:' + normalizeCode(code)));
    return [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function decrypt(envelope, code, subtle=globalThis.crypto.subtle) {
    if (!envelope || Array.isArray(envelope) || Object.keys(envelope).sort().join(',') !== 'ciphertext,iv,rounds,salt,version' || envelope.version !== 1 || envelope.rounds !== 600000) throw Error('Invalid envelope');
    code = normalizeCode(code);
    const salt = decode(envelope.salt,16), iv = decode(envelope.iv,12), ciphertext = decode(envelope.ciphertext);
    if (ciphertext.length < 16 || ciphertext.length > maxBytes+4112) throw Error('Invalid ciphertext');
    const material = await subtle.importKey('raw',utf8.encode(code),'PBKDF2',false,['deriveKey']);
    const key = await subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},material,{name:'AES-GCM',length:256},false,['decrypt']);
    const plain = await subtle.decrypt({name:'AES-GCM',iv,additionalData:utf8.encode('kamome-private-post:v1:'+await locator(code,subtle)),tagLength:128},key,ciphertext);
    const payload = JSON.parse(decoder.decode(plain));
    if (payload?.version !== 1 || !/^\/posts\/[a-f0-9]{48}\/$/.test(payload.path || '') || !payload.languages?.zh || !Array.isArray(payload.tags)) throw Error('Invalid article');
    for (const [language, version] of Object.entries(payload.languages)) {
      if (!['zh','ja','en'].includes(language) || typeof version?.title !== 'string' || typeof version.html !== 'string') throw Error('Invalid version');
    }
    return payload;
  }
  function displayTime(value) {
    if (!value) return '';
    let text=String(value).trim().replace(/^(\d{4}-\d{2}-\d{2})\s+/,'$1T').replace(/\s+([+-]\d{2}:?\d{2})$/,'$1');
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text+='T00:00:00';
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text)) text+='+08:00';
    const date=new Date(text);
    if (!Number.isFinite(date.getTime())) return '';
    const fields=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(part=>[part.type,part.value]));
    return `${fields.year}.${fields.month}.${fields.day} ${fields.hour}:${fields.minute}:${fields.second}`;
  }
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined') module.exports = {normalizeCode,locator,decrypt,displayTime};
    return;
  }
  const dialog = document.querySelector('#private-access-dialog');
  if (!dialog) return;
  const opener = document.querySelector('#private-access-open');
  const input = dialog.querySelector('input'), form = dialog.querySelector('form');
  const status = dialog.querySelector('[role="status"]'), verifying = dialog.querySelector('.sealed-verifying');
  const main = document.querySelector('#main'), missing = document.querySelector('#private-not-found');
  const base = new URL(dialog.dataset.base,location.href);
  if (base.origin !== location.origin || !opener || !main || !missing) return;
  let generation=0, busy=false, payload=null, controller=null, autoSubmit=null, mathLoading=null;
  let languageButtons=null, articleBody=null, titleNode=null, language='zh';
  const errorText='访问码不正确，或文章暂时无法打开。';
  const puzzleUI=window.KamomePuzzle?.attach(dialog,input,status,()=>window.KamomePuzzle.loadPrivate(location.pathname,base));

  const isBlogHome = location.origin === 'https://ushg8877.github.io'
    && (location.pathname === base.pathname || location.pathname === base.pathname + 'index.html')
    && !!main.querySelector('.home-layout');
  const isContestInvite = value => isBlogHome && /^CFP-[A-Za-z0-9_-]{43}$/.test(value);
  const contestOrigin = 'https://kamome-call-for-problems.snowytulip34.chatgpt.site';

  function setupContestEntry() {
    const panel = document.createElement('div');
    panel.className = 'sealed-verifying';
    panel.hidden = true;
    const message = document.createElement('span');
    message.setAttribute('role','status');
    const retry = document.createElement('button');
    retry.className = 'puzzle-verify';
    retry.type = 'button';
    retry.textContent = '进入比赛';
    panel.append(message,retry);
    dialog.append(panel);
    let contestWindow = null, sent = false;

    function clear() {
      contestWindow = null;
      sent = false;
      panel.hidden = true;
    }

    function open() {
      if (!dialog.open || !isContestInvite(input.value)) return;
      clearTimeout(autoSubmit);
      sent = false;
      contestWindow = window.open(contestOrigin + '/#blog-entry','_blank');
      message.textContent = contestWindow
        ? '已在新标签页打开征题站。若首次登录后没有进入比赛，请回来再点一次。'
        : '浏览器拦截了新标签页。请点击下方按钮进入比赛。';
      panel.hidden = false;
    }

    window.addEventListener('message',event=>{
      if (!contestWindow || event.origin !== contestOrigin || event.source !== contestWindow
          || !dialog.open || !isContestInvite(input.value)) return;
      if (event.data?.type === 'cfp-ready' && !sent) {
        sent = true;
        contestWindow.postMessage({type:'cfp-enter',key:input.value},contestOrigin);
      } else if (event.data?.type === 'cfp-ack' && sent) {
        input.value = '';
        clear();
        dialog.close();
      }
    });
    retry.addEventListener('click',open);
    input.addEventListener('input',clear);
    dialog.addEventListener('close',clear);
    window.addEventListener('pagehide',clear);
    return open;
  }
  const enterContest = isBlogHome ? setupContestEntry() : null;

  function statusText(text,error=false) {
    status.textContent=text;input.setAttribute('aria-invalid',String(error));
  }
  function clearArticle() {
    window.KamomePDF?.closeWithin(articleBody);
    if (!payload) return;
    // Detach all plaintext, images and in-flight render targets before releasing it.
    main.replaceChildren(missing.content.cloneNode(true));
    document.title='页面未找到 · Kamome\'s Blog';
    payload=null;articleBody=null;titleNode=null;languageButtons=null;
  }
  function lock() {
    puzzleUI?.cancel();
    generation++;controller?.abort();controller=null;clearTimeout(autoSubmit);
    document.dispatchEvent(new Event('kamome-private-lock'));
    clearArticle();busy=false;input.value='';input.disabled=false;verifying.hidden=true;
    opener.dataset.verified='false';opener.querySelector('span').textContent='验证访问码';
    statusText('');if(dialog.open)dialog.close();
  }
  opener.addEventListener('click',()=>{
    if(busy)return;
    if(payload){lock();return;}
    statusText('');dialog.showModal();input.focus();puzzleUI?.refresh();
  });
  dialog.addEventListener('click',event=>{if(event.target===dialog)lock();});
  dialog.addEventListener('cancel',event=>{event.preventDefault();lock();});
  dialog.addEventListener('close',()=>{input.value='';clearTimeout(autoSubmit);puzzleUI?.cancel();});
  function openVerifyLink() {
    if (isBlogHome && location.hash === '#verify' && !dialog.open) opener.click();
  }
  window.addEventListener('hashchange', openVerifyLink);
  openVerifyLink();

  input.addEventListener('input',()=>{
    clearTimeout(autoSubmit);statusText('');
    const articleCode = input.dataset.puzzle !== 'true' && /^[A-Fa-f0-9]{32}$/.test(input.value.replace(/[\s-]/g,''));
    if (articleCode || isContestInvite(input.value)) {
      autoSubmit = setTimeout(()=>{if (!busy && dialog.open) form.requestSubmit();},180);
    }
  });

  function fragment(html) {
    const template=document.createElement('template');template.innerHTML=html;
    const allowed=new Set(['P','BR','HR','STRONG','EM','DEL','S','B','I','U','CODE','PRE','BLOCKQUOTE','UL','OL','LI','H1','H2','H3','H4','H5','H6','TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','SUP','SUB','A','SPAN','DIV','SECTION','IMG']);
    const classes=new Set(['math-inline','math-display','local-secret','local-secret-inline','local-secret-body','blog-poll']);
    function copy(nodes,target) {
      for(const child of nodes) {
        if(child.nodeType===3){target.append(document.createTextNode(child.textContent));continue;}
        if(child.nodeType!==1)continue;
        if(window.KamomeImageCaptions?.copy(child,target,copy))continue;
        if(!allowed.has(child.tagName))continue;
        if(child.tagName==='DIV'&&child.classList.contains('pdf-embed')){
          const descriptor=window.KamomePDF?.cleanDescriptor(child.getAttribute('data-pdf'));
          if(descriptor){
            const card=document.createElement('div');card.className='pdf-embed';
            card.dataset.pdf=descriptor;target.append(card);
          }
          continue;
        }
        const clean=document.createElement(child.tagName.toLowerCase());
        for(const name of child.classList)if(classes.has(name))clean.classList.add(name);
        if(clean.classList.contains('blog-poll')&&/^[a-f0-9]{32}$/.test(child.getAttribute('data-poll-id')||'')){
          clean.dataset.pollId=child.getAttribute('data-poll-id');
          if(/^[a-f0-9]{64}$/.test(child.getAttribute('data-poll-key')||''))clean.dataset.pollKey=child.getAttribute('data-poll-key');
        }
        if(clean.classList.contains('local-secret')){clean.tabIndex=0;clean.setAttribute('aria-label','黑幕');}
        if(child.hasAttribute('data-tex')&&(clean.classList.contains('math-inline')||clean.classList.contains('math-display')))clean.dataset.tex=child.getAttribute('data-tex');
        if(child.tagName==='IMG') {
          const source=child.getAttribute('src')||'';
          if(!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(source)||source.length>12*1024*1024)continue;
          clean.src=source;clean.alt=child.getAttribute('alt')||'';clean.loading='lazy';clean.referrerPolicy='no-referrer';
        }
        if(child.tagName==='A') {
          const href=child.getAttribute('href')||'';
          try {
            const url=new URL(href,location.href);
            if(['http:','https:','mailto:'].includes(url.protocol)&&!url.username&&!url.password){clean.href=url.href;clean.rel='noopener noreferrer';clean.referrerPolicy='no-referrer';}
          }catch{}
        }
        if(child.tagName==='OL'&&/^-?\d{1,6}$/.test(child.getAttribute('start')||''))clean.setAttribute('start',child.getAttribute('start'));
        copy(child.childNodes,clean);target.append(clean);
      }
    }
    const result=document.createDocumentFragment();copy(template.content.childNodes,result);return result;
  }


function setupSecrets(root) {
  const structure = /^(P|DIV|SECTION|BLOCKQUOTE|UL|OL|LI|H[1-6]|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|DL|DT|DD|PRE)$/;
  function maskText(parent) {
    for (const child of [...parent.childNodes]) {
      if (child.nodeType === 3 && !child.textContent.trim()) continue;
      if (child.nodeType === 1) {
        if (/^(IMG|BR|HR)$/.test(child.tagName) || child.matches('.pdf-embed,.captioned-image')) continue;
        // Keep the mask outside math: KaTeX replaces the math element's children.
        if (!child.hasAttribute('data-tex') && (structure.test(child.tagName) || child.querySelector('img,.pdf-embed'))) {
          maskText(child); continue;
        }
      } else if (child.nodeType !== 3) continue;
      const tag = child.nodeType === 1 && structure.test(child.tagName) ? 'div' : 'span';
      const mask = document.createElement(tag), text = document.createElement(tag);
      mask.className = 'local-secret-text-mask'; text.className = 'local-secret-text';
      child.replaceWith(mask); text.append(child); mask.append(text);
    }
  }
  for (const node of root.querySelectorAll('.local-secret')) {
    if (node.dataset.secretSetup) continue;
    node.dataset.secretSetup = 'true';
    const body = node.querySelector('.local-secret-body'); if (!body) continue;
    const media = Boolean(body.querySelector('img,.pdf-embed'));
    if (media) { node.classList.add('local-secret-media'); maskText(body); }
    const targets = media ? [...body.querySelectorAll('.local-secret-text')] : [body];
    if (!targets.length) { node.removeAttribute('tabindex'); node.removeAttribute('aria-label'); continue; }
    let hover = false, focus = false, pinned = false, suppressed = false, pointer = false;
    function render() {
      const revealed = pinned || (!suppressed && (hover || focus));
      node.dataset.revealed = String(revealed); node.setAttribute('aria-expanded', String(revealed));
      for (const target of targets) { target.inert = !revealed; target.setAttribute('aria-hidden', String(!revealed)); }
    }
    function toggle() {
      pinned = !pinned; suppressed = !pinned; focus = false;
      if (!pinned) hover = false;
      render();
    }
    node.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch' || event.pointerType === 'pen') return;
      suppressed = false; hover = true; render();
    });
    node.addEventListener('pointerleave', () => { hover = false; render(); });
    node.addEventListener('pointerdown', () => { pointer = true; });
    node.addEventListener('focusin', () => {
      if (!pointer) { suppressed = false; focus = true; render(); }
    });
    node.addEventListener('focusout', event => {
      if (node.contains(event.relatedTarget)) return;
      pointer = false; focus = false; render();
    });
    node.addEventListener('click', event => {
      if (event.target.closest('a,img,.pdf-embed')) return;
      toggle();
    });
    node.addEventListener('keydown', event => {
      if (event.target !== node || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault(); pointer = false; toggle();
    });
    render();
  }
}

  function loadMath() {
    if(window.katex)return Promise.resolve(window.katex);
    if(mathLoading)return mathLoading;
    mathLoading=new Promise((resolve,reject)=>{
      const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('assets/private-reader/katex/katex.min.css',base);document.head.append(style);
      const script=document.createElement('script');script.src=new URL('assets/private-reader/katex/katex.min.js',base);script.referrerPolicy='no-referrer';
      const timeout=setTimeout(()=>reject(Error('Math unavailable')),10000);
      script.onload=()=>{clearTimeout(timeout);window.katex?resolve(window.katex):reject(Error('Math unavailable'));};
      script.onerror=()=>{clearTimeout(timeout);reject(Error('Math unavailable'));};document.head.append(script);
    }).catch(error=>{mathLoading=null;throw error;});
    return mathLoading;
  }
  async function renderMath(body,token) {
    const nodes=[...body.querySelectorAll('[data-tex]')];if(!nodes.length)return;
    try {
      const math=await loadMath();
      for(let index=0;index<nodes.length;index++) {
        if(token!==generation||!body.isConnected||!payload)return;
        const node=nodes[index];
        math.render(node.dataset.tex,node,{displayMode:node.classList.contains('math-display'),throwOnError:false,macros:{'\\d':'\\mathrm{d}'},trust:false,strict:'error',maxExpand:1000,maxSize:20});
        if(index%16===15)await new Promise(resolve=>setTimeout(resolve,0));
      }
    }catch { /* The original TeX remains readable if local resources fail. */ }
  }
  function showLanguage(next) {
    if(!payload?.languages[next])return;
    window.KamomePDF?.closeWithin(articleBody);
    language=next;const version=payload.languages[next];
    titleNode.textContent=version.title;document.title=version.title+' · Kamome\'s Blog';
    articleBody.replaceChildren(fragment(version.html));articleBody.lang=next==='zh'?'zh-CN':next;
    for(const button of languageButtons.children)button.setAttribute('aria-pressed',String(button.dataset.language===next));
    setupSecrets(articleBody);
    renderMath(articleBody,generation);
  }
  function showArticle(value) {
    payload=value;
    const article=document.createElement('article');article.className='reading';
    const back=document.createElement('a');back.className='back';back.href=base.href;back.textContent='← 所有文章';back.rel='noreferrer';article.append(back);
    const header=document.createElement('header');header.className='post-header';
    const date=document.createElement('div');date.className='post-meta';
    const first=document.createElement('time');first.textContent=displayTime(value.first_published_at||value.date);date.append(first);
    if (value.updated_at) {const updated=document.createElement('time');updated.textContent='更新于 '+displayTime(value.updated_at);date.append(updated);}
    header.append(date);
    titleNode=document.createElement('h1');titleNode.id='article-title';header.append(titleNode);
    languageButtons=document.createElement('div');languageButtons.className='article-languages';languageButtons.hidden=Object.keys(value.languages).length<2;
    for(const [code,label] of [['zh','中文'],['ja','日本語'],['en','English']]) {
      if(!value.languages[code])continue;
      const button=document.createElement('button');button.type='button';button.dataset.language=code;button.textContent=label;button.addEventListener('click',()=>showLanguage(code));languageButtons.append(button);
    }
    header.append(languageButtons);article.append(header);
    articleBody=document.createElement('div');articleBody.id='article-body';articleBody.className='prose';article.append(articleBody);
    main.replaceChildren(article);
    const policy=document.querySelector('meta[name="referrer"]')||document.createElement('meta');policy.name='referrer';policy.content='no-referrer';document.head.append(policy);
    showLanguage('zh');opener.dataset.verified='true';opener.querySelector('span').textContent='通过';main.focus();
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();clearTimeout(autoSubmit);if(busy)return;
    if (isContestInvite(input.value)) {
      enterContest();
      return;
    }
    const token=++generation,path=location.pathname;busy=true;input.disabled=true;verifying.hidden=false;
    statusText('正在验证并解密…');let code=input.value;input.value='';
    const abort=new AbortController();controller=abort;let timer=null,puzzle=null;
    try {
      if(!/^\/posts\/[a-f0-9]{48}\/$/.test(path))throw Error('Unavailable');
      if(window.KamomePuzzle)puzzle=await window.KamomePuzzle.loadPrivate(path,base);
      if(token!==generation||location.pathname!==path)return;
      puzzleUI?.set(puzzle);
      if(puzzle){statusText('正在验证谜底…');code=await window.KamomePuzzle.unlock(puzzle,code);}
      code=normalizeCode(code);
      if(token!==generation||location.pathname!==path)return;
      timer=setTimeout(()=>abort.abort(),10000);
      const id=await locator(code);if(token!==generation)return;
      const url=new URL('assets/private-posts/'+id+'.json',base);
      const response=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:abort.signal});
      if(!response.ok)throw Error('Unavailable');
      if(Number(response.headers.get('content-length'))>maxBytes*2)throw Error('Too large');
      const raw=await response.text();if(raw.length>maxBytes*2)throw Error('Too large');
      const value=await decrypt(JSON.parse(raw),code);code='';
      if(token!==generation)return;
      // Check the authenticated path before any plaintext reaches the page.
      // A code must never discover or redirect to an article from another URL.
      if(value.path!==path||location.pathname!==path)throw Error('Unavailable');
      dialog.close();showArticle(value);statusText('');
    }catch {
      if(token===generation)statusText(puzzle?'谜底不正确，或文章暂时无法打开。':errorText,true);
    }finally {
      code='';clearTimeout(timer);
      if(token===generation){busy=false;input.disabled=false;verifying.hidden=true;controller=null;if(dialog.open)input.focus();}
    }
  });
  window.addEventListener('pagehide',lock);
  window.addEventListener('pageshow',event=>{if(event.persisted)lock();});
  window.addEventListener('popstate',lock);
})();
