// Static method/path inventory for this project's literal Nest registrations. No Nest bootstrap.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { methods, output } = require('./build-team-openapi.cjs');

function implementedRoutes(entry=path.resolve(__dirname,'../src/app.module.ts'), read=f=>fs.readFileSync(f,'utf8')) {
  const routes = new Set(), visited = new Set();
  function visit(file, className, kind) {
    const identity = file+'#'+className;
    if (visited.has(identity)) return;
    visited.add(identity);
    const source = ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true);
    const fail = message => { throw Error(identity+': '+message); };
    if (source.parseDiagnostics.length) fail('Invalid TypeScript');
    const imports = new Map();
    for (const decl of source.statements.filter(ts.isImportDeclaration)) {
      const bindings=decl.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      for (const binding of bindings.elements) imports.set(binding.name.text,{
        from:decl.moduleSpecifier.text,name:(binding.propertyName??binding.name).text,
      });
    }
    const cls = source.statements.find(n=>ts.isClassDeclaration(n) && n.name?.text===className);
    if (!cls) fail('Class not found');
    function decorators(n) {
      return (ts.getDecorators(n)??[]).flatMap(d=>{
        const call=d.expression;
        if (!ts.isCallExpression(call)) return [];
        const imported=imports.get(call.expression.getText(source));
        return imported?.from==='@nestjs/common' ? [{name:imported.name,args:call.arguments}] : [];
      });
    }
    const registration=decorators(cls).find(d=>d.name===kind);
    if (!registration) fail('Missing @'+kind);
    function literalPaths(arg) {
      if (!arg) return [''];
      if (ts.isStringLiteralLike(arg)) return [arg.text];
      if (ts.isArrayLiteralExpression(arg)) return arg.elements.flatMap(literalPaths);
      fail('Unsupported route expression '+arg.getText(source));
    }
    if (kind==='Controller') {
      const bases=literalPaths(registration.args[0]);
      for (const member of cls.members) {
        for (const {name,args} of decorators(member)) {
          const method=name.toLowerCase();
          if (['All','RequestMapping','Version'].includes(name)) fail('Unsupported route decorator @'+name);
          if (!methods.has(method)) continue;
          for (const base of bases) for (const suffix of literalPaths(args[0])) {
            const route='/'+[base,suffix].join('/').split('/').filter(Boolean).join('/');
            if (/[?*()+]/.test(route)) fail('Unsupported path pattern '+route);
            const op=method.toUpperCase()+' '+route.replace(/:(\w+)/g,'{$1}');
            if (routes.has(op)) fail('Duplicate controller operation '+op);
            routes.add(op);
          }
        }
      }
      return;
    }
    const meta=registration.args[0];
    if (!meta || !ts.isObjectLiteralExpression(meta)) fail('Expected literal module metadata');
    for (const prop of meta.properties) {
      if (ts.isSpreadAssignment(prop)) fail('Unsupported module metadata spread');
      const field=prop.name?.getText(source);
      if (!['controllers','imports'].includes(field)) continue;
      if (!ts.isArrayLiteralExpression(prop.initializer)) fail('Expected literal '+field+' array');
      for (const child of prop.initializer.elements) {
        const dynamic=ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression);
        const ref=imports.get((dynamic?child.expression.expression:child).getText(source));
        if (!ref) fail('Unsupported registration '+child.getText(source));
        if (field==='imports' && ref.from.startsWith('@nestjs/') && ref.name!=='RouterModule') continue;
        if (dynamic || !ref.from.startsWith('.')) fail('Unsupported registration '+child.getText(source));
        visit(path.resolve(path.dirname(file),ref.from+'.ts'),ref.name,field==='controllers'?'Controller':'Module');
      }
    }
  }
  visit(entry,'AppModule','Module');
  return routes;
}

function compare(implemented, document) {
  const documented=new Set();
  for (const [url,item] of Object.entries(document.paths)) {
    for (const method of Object.keys(item).filter(m=>methods.has(m))) documented.add(method.toUpperCase()+' '+url);
  }
  const missing=[...implemented].filter(op=>!documented.has(op)).sort();
  const extra=[...documented].filter(op=>!implemented.has(op)).sort();
  return {implemented:implemented.size,documented:documented.size,matched:implemented.size-missing.length,missing,extra};
}
if (require.main===module) {
  const result=compare(implementedRoutes(),JSON.parse(fs.readFileSync(output,'utf8')));
  console.log(JSON.stringify(result,null,2));
  if (result.missing.length || result.extra.length) process.exitCode=1;
}
module.exports={implementedRoutes,compare};
