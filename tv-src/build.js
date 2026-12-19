/* Build da TV do salão:  npm run build:tv
   Uma fonte só (tv-src/) -> public/salao/ em ES5, para TVs antigas e novas. O resultado vai no git,
   então o Railway (imagem Python) não precisa de Node. */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const babel = require('@babel/core'), acorn = require('acorn');
const SRC = __dirname, OUT = path.join(SRC, '..', 'public', 'salao');
const ler = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/\r\n/g, '\n');

// Ícones: tira só os usados do conjunto do sistema (public/icons.js continua sendo a única fonte)
const caixa = { window: {}, document: { readyState: 'loading', addEventListener() {} } };
vm.runInNewContext(fs.readFileSync(path.join(OUT, '..', 'icons.js'), 'utf8'), caixa);
const { svg, names } = caixa.window.ImperadorIcons;
const fonte = ler('tv.js');
const icones = {};
for (const m of fonte.matchAll(/\bI\('([a-z-]+)'/g)) {
  if (!names().includes(m[1])) throw new Error('Ícone não existe em public/icons.js: ' + m[1]);
  icones[m[1]] = svg(m[1], '__T__');
}

const { code } = babel.transformSync(ler('polyfills.js') + fonte.replace('__ICONES__', () => JSON.stringify(icones)), {
  babelrc: false, configFile: false, sourceType: 'script', comments: false,
  presets: [[require.resolve('@babel/preset-env'), { targets: { chrome: '47' }, forceAllTransforms: true, modules: false }]],
});
acorn.parse(code, { ecmaVersion: 5 });   // falha o build se sobrar qualquer sintaxe acima de ES5
const css = ler('tv.css');
const versao = crypto.createHash('sha1').update(code + css).digest('hex').slice(0, 10);
const html = ler('index.html').replace(/__VERSAO__/g, versao);
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) acorn.parse(m[1], { ecmaVersion: 5 });

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'tv.js'), '/* Gerado por tv-src/build.js: não edite aqui. */\n' + code + '\n');
fs.writeFileSync(path.join(OUT, 'tv.css'), css);
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`TV ${versao}: tv.js ${code.length} (ES5 conferido), tv.css ${css.length}, ícones: ${Object.keys(icones).join(', ')}`);
