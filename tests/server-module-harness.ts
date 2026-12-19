import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Execute the production module while replacing framework and database I/O.
// Unknown imports fail closed, so tests cannot load application credentials.
export function loadServerModule<T>(
  file: URL,
  dependencies: Record<string, unknown>,
): T {
  const source = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const compiledModule = { exports: {} };
  runInNewContext(source, {
    module: compiledModule,
    exports: compiledModule.exports,
    require(name: string) {
      if (!(name in dependencies))
        throw new Error(`Unexpected test dependency: ${name}`);
      return dependencies[name];
    },
    Date,
    process: { env: {} },
    console,
  });
  return compiledModule.exports as T;
}
