// Developer-only provenance probe. Run against a trusted, clean pinned checkout with its official JS runner already built.
const Module=require('node:module');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const {createRequire}=Module;
const {execFileSync}=require('node:child_process');
const [checkout, runnerConfig, output, mode, extra] = process.argv.slice(2);
if (!checkout || !runnerConfig || !output || extra || (mode !== undefined && mode !== '--edit')) {
 throw Error('Usage: node capture-js-fourslash-reference.cjs <checkout> <fixture runner config> <output> [--edit]');
}
const editing = mode === '--edit';
const name = editing ? 'unreachableStatementNodeReuse' : 'squiggleIllegalInterfaceExtension';
const sourceHash = editing ? '1cd4372c488995c19e0d7ce9ab667489e71f006857efdad5cabe22c20c27acc8' : 'd39d327e3f87aebedad99993a02aaa559a5b4a9c7a80210f3abe467929ce2bd4';
const [root,config,out] = [checkout, runnerConfig, output].map(x=>path.resolve(x));
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const entry=path.join(root,'built/local/run.js');
const original=fs.readFileSync(entry);
const actual=hash(original);
const expected={'5.9.3':'92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca','6.0.3':'5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1'};
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version;
const commits={'5.9.3':'c63de15a992d37f0d6cec03ac7631872838602cb','6.0.3':'050880ce59e30b356b686bd3144efe24f875ebc8'};
if(actual!==expected[version]||execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!==commits[version])throw Error('not a pinned runner');
const source=path.join(root, 'tests/cases/fourslash', `${name}.ts`);
if(hash(fs.readFileSync(source))!==sourceHash ||
   hash(fs.readFileSync(config))!=='542f2730ce4ea3f9cb697332a645318e4db46cf60bbf5716db7b032d3331b8df')throw Error('not the pinned source or runner config');
const hook='      getDiagnostics(fileName, includeSuggestions = false) {\n        return [';
const modification='      getDiagnostics(fileName, includeSuggestions = false) {\n        const diagnostics = [';
const end='...includeSuggestions ? this.languageService.getSuggestionDiagnostics(fileName) : emptyArray\n        ];\n      }\n      getAllDiagnostics() {';
let bytes=original.toString('utf8');
if(bytes.split(hook).length!==2||bytes.split(end).length!==2)throw Error('hook not unique');
bytes=bytes.replace(hook,modification).replace(end, end.replace('];\n      }','];\n        globalThis.__captureOfficialDiagnostics(this, fileName, includeSuggestions, diagnostics);\n        return diagnostics;\n      }'));
const events=[];
if (editing) {
 const editHook='          script.editContent(start3, end, newText);';
 if(bytes.split(editHook).length!==2)throw Error('edit hook not unique');
 bytes=bytes.replace(editHook, '          const before = script.content;\n'+editHook+'\n          globalThis.__captureOfficialEdit(fileName, start3, end, newText, before, script.content, script.version);');
 globalThis.__captureOfficialEdit=(fileName,start,end,text,before,after,version)=>events.push({kind:'edit',fileName,start,end,text,before,after,version});
}
const Mocha=createRequire(entry)('mocha');
const mocha=new Mocha({reporter:function(){},timeout:10000});
const target=new RegExp(`${name}\\.ts runs correctly$`);
mocha.grep(target);
mocha.suite.emit('pre-require',globalThis,entry,mocha);
const records=[];
const diagnostic=(d)=>({file:d.file?.fileName,start:d.start??null,length:d.length??null,category:d.category,code:d.code,messageText:d.messageText,related:(d.relatedInformation??[]).map(diagnostic)});
globalThis.__captureOfficialDiagnostics=(state,fileName,includeSuggestions,diags)=>{
 const host=state.languageServiceAdapterHost;
 if (editing) events.push({kind:'diagnostics',index:records.length});
 records.push({fileName,includeSuggestions,hostCwd:host.getCurrentDirectory?.()??host.vfs.cwd(),caseSensitive:host.useCaseSensitiveFileNames(),hostFiles:host.getFilenames(), ...(editing ? {scripts:host.getFilenames().map(fileName=>({fileName,text:host.readFile(fileName),version:host.getScriptVersion(fileName)}))} : {}), options:host.getCompilationSettings(), activeContent:host.readFile(fileName), libFile:host.getDefaultLibFileName(), libBytes:hash(host.readFile(host.getDefaultLibFileName())), libNames:state.languageService.getProgram().getSourceFiles().map(f=>[f.fileName,hash(f.text)]), inputFiles:state.testData.files.map(f=>({fileName:f.fileName,sha256:hash(f.content)})),activeFile:state.activeFile.fileName,diagnostics:diags.map(diagnostic)});
};
const saved=process.argv;
try {
 process.argv=[process.execPath,entry,`--config=${config}`];process.chdir(root);
 const module=new Module(entry,require.main);module.filename=entry;module.paths=Module._nodeModulePaths(path.dirname(entry));
 module._compile(bytes,entry);
} finally {process.argv=saved;}
const summary={version,runnerSha256:actual,target:String(target),passes:[],failures:[],records,...(editing ? {events} : {})};
const runner=mocha.run(failures=>{
 fs.writeFileSync(out,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
 if(failures||summary.passes.length!==1||records.length!==(editing ? 2 : 4))process.exitCode=1;
});
runner.on('pass',t=>summary.passes.push(t.fullTitle()));
runner.on('fail',(t,e)=>summary.failures.push({title:t.fullTitle(),message:e.message}));
