/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { extname } from "node:path";

export interface GrammarSpec {
  language: string;
  wasmName: string;
  symbolNodeTypes: ReadonlySet<string>;
  importNodeTypes: ReadonlySet<string>;
  callNodeTypes: ReadonlySet<string>;
}

const TS_GRAMMAR: GrammarSpec = {
  language: "typescript",
  wasmName: "tree-sitter-typescript.wasm",
  symbolNodeTypes: new Set([
    "function_declaration",
    "generator_function_declaration",
    "class_declaration",
    "abstract_class_declaration",
    "interface_declaration",
    "type_alias_declaration",
    "enum_declaration",
    "method_definition",
    "lexical_declaration",
  ]),
  importNodeTypes: new Set(["import_statement", "export_statement"]),
  callNodeTypes: new Set(["call_expression", "new_expression"]),
};

export const EXT_TO_GRAMMAR: Record<string, GrammarSpec> = {
  ".ts": TS_GRAMMAR,
  ".mts": TS_GRAMMAR,
  ".cts": TS_GRAMMAR,
  ".tsx": { ...TS_GRAMMAR, language: "tsx", wasmName: "tree-sitter-tsx.wasm" },
  ".js": { ...TS_GRAMMAR, language: "javascript", wasmName: "tree-sitter-javascript.wasm" },
  ".jsx": { ...TS_GRAMMAR, language: "javascript", wasmName: "tree-sitter-javascript.wasm" },
  ".mjs": { ...TS_GRAMMAR, language: "javascript", wasmName: "tree-sitter-javascript.wasm" },
  ".cjs": { ...TS_GRAMMAR, language: "javascript", wasmName: "tree-sitter-javascript.wasm" },
  ".py": {
    language: "python",
    wasmName: "tree-sitter-python.wasm",
    symbolNodeTypes: new Set(["function_definition", "async_function_definition", "class_definition"]),
    importNodeTypes: new Set(["import_statement", "import_from_statement"]),
    callNodeTypes: new Set(["call", "decorator"]),
  },
  ".php": {
    language: "php",
    wasmName: "tree-sitter-php.wasm",
    symbolNodeTypes: new Set([
      "function_definition",
      "method_declaration",
      "class_declaration",
      "interface_declaration",
      "trait_declaration",
    ]),
    importNodeTypes: new Set(["namespace_use_declaration"]),
    callNodeTypes: new Set(["function_call_expression", "member_call_expression", "scoped_call_expression"]),
  },
  ".go": {
    language: "go",
    wasmName: "tree-sitter-go.wasm",
    symbolNodeTypes: new Set(["function_declaration", "method_declaration", "type_declaration"]),
    importNodeTypes: new Set(["import_declaration"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".rs": {
    language: "rust",
    wasmName: "tree-sitter-rust.wasm",
    symbolNodeTypes: new Set(["function_item", "struct_item", "enum_item", "trait_item", "impl_item"]),
    importNodeTypes: new Set(["use_declaration"]),
    callNodeTypes: new Set(["call_expression", "macro_invocation"]),
  },
  ".java": {
    language: "java",
    wasmName: "tree-sitter-java.wasm",
    symbolNodeTypes: new Set(["method_declaration", "class_declaration", "interface_declaration", "enum_declaration"]),
    importNodeTypes: new Set(["import_declaration"]),
    callNodeTypes: new Set(["method_invocation", "object_creation_expression"]),
  },
  ".cs": {
    language: "csharp",
    wasmName: "tree-sitter-c_sharp.wasm",
    symbolNodeTypes: new Set([
      "method_declaration",
      "class_declaration",
      "interface_declaration",
      "struct_declaration",
      "enum_declaration",
    ]),
    importNodeTypes: new Set(["using_directive"]),
    callNodeTypes: new Set(["invocation_expression"]),
  },
  ".c": {
    language: "c",
    wasmName: "tree-sitter-c.wasm",
    symbolNodeTypes: new Set(["function_definition", "struct_specifier", "enum_specifier", "type_definition"]),
    importNodeTypes: new Set(["preproc_include"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".cpp": {
    language: "cpp",
    wasmName: "tree-sitter-cpp.wasm",
    symbolNodeTypes: new Set(["function_definition", "class_specifier", "struct_specifier", "namespace_definition"]),
    importNodeTypes: new Set(["preproc_include"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".cc": {
    language: "cpp",
    wasmName: "tree-sitter-cpp.wasm",
    symbolNodeTypes: new Set(["function_definition", "class_specifier", "struct_specifier"]),
    importNodeTypes: new Set(["preproc_include"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".h": {
    language: "cpp",
    wasmName: "tree-sitter-cpp.wasm",
    symbolNodeTypes: new Set(["function_definition", "class_specifier", "struct_specifier"]),
    importNodeTypes: new Set(["preproc_include"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".hpp": {
    language: "cpp",
    wasmName: "tree-sitter-cpp.wasm",
    symbolNodeTypes: new Set(["function_definition", "class_specifier", "struct_specifier"]),
    importNodeTypes: new Set(["preproc_include"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".rb": {
    language: "ruby",
    wasmName: "tree-sitter-ruby.wasm",
    symbolNodeTypes: new Set(["method", "singleton_method", "class", "module"]),
    importNodeTypes: new Set(["call"]),
    callNodeTypes: new Set(["call"]),
  },
  ".kt": {
    language: "kotlin",
    wasmName: "tree-sitter-kotlin.wasm",
    symbolNodeTypes: new Set(["function_declaration", "class_declaration", "object_declaration"]),
    importNodeTypes: new Set(["import_header"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".swift": {
    language: "swift",
    wasmName: "tree-sitter-swift.wasm",
    symbolNodeTypes: new Set(["function_declaration", "class_declaration", "struct_declaration", "protocol_declaration"]),
    importNodeTypes: new Set(["import_declaration"]),
    callNodeTypes: new Set(["call_expression"]),
  },
  ".dart": {
    language: "dart",
    wasmName: "tree-sitter-dart.wasm",
    symbolNodeTypes: new Set(["function_signature", "method_signature", "class_definition"]),
    importNodeTypes: new Set(["import_or_export"]),
    callNodeTypes: new Set(["method_invocation"]),
  },
  ".scala": {
    language: "scala",
    wasmName: "tree-sitter-scala.wasm",
    symbolNodeTypes: new Set(["function_definition", "class_definition", "trait_definition", "object_definition"]),
    importNodeTypes: new Set(["import_declaration"]),
    callNodeTypes: new Set(["call_expression"]),
  },
};

export const TEXT_FALLBACK_EXTS = new Set([
  ".json",
  ".sql",
  ".prisma",
  ".md",
  ".css",
  ".html",
  ".yml",
  ".yaml",
  ".toml",
  ".sh",
  ".ps1",
]);

export function shouldIndexFilename(name: string): boolean {
  const ext = extname(name).toLowerCase();
  return Boolean(EXT_TO_GRAMMAR[ext] || TEXT_FALLBACK_EXTS.has(ext));
}
