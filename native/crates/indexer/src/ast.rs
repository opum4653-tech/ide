use napi_derive::napi;
use std::path::Path;
use tree_sitter::{Language, Node, Parser};

#[napi(object)]
pub struct NativeSymbolSummary {
    pub name: String,
    pub kind: String,
    pub line: u32,
    pub end_line: u32,
    pub signature: Option<String>,
}

#[napi(object)]
pub struct NativeEdgeSummary {
    pub edge_kind: String,
    pub from_symbol: String,
    pub to_target: String,
    pub line: u32,
}

#[napi(object)]
pub struct NativeParsedCodeResult {
    pub language: String,
    pub ast_parsed: bool,
    pub symbols: Vec<NativeSymbolSummary>,
    pub edges: Vec<NativeEdgeSummary>,
}

struct LangConfig {
    language_name: &'static str,
    ts_language: Language,
    symbol_kinds: &'static [&'static str],
    import_kinds: &'static [&'static str],
    call_kinds: &'static [&'static str],
}

fn config_for_extension(ext: &str) -> Option<LangConfig> {
    match ext {
        "ts" | "mts" | "cts" | "js" | "mjs" | "cjs" => Some(LangConfig {
            language_name: if ext.starts_with('j') { "javascript" } else { "typescript" },
            ts_language: tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
            symbol_kinds: &[
                "function_declaration",
                "class_declaration",
                "interface_declaration",
                "type_alias_declaration",
                "enum_declaration",
                "method_definition",
                "lexical_declaration",
            ],
            import_kinds: &["import_statement", "export_statement"],
            call_kinds: &["call_expression", "new_expression"],
        }),
        "tsx" | "jsx" => Some(LangConfig {
            language_name: if ext == "jsx" { "javascript" } else { "tsx" },
            ts_language: tree_sitter_typescript::LANGUAGE_TSX.into(),
            symbol_kinds: &[
                "function_declaration",
                "class_declaration",
                "interface_declaration",
                "type_alias_declaration",
                "enum_declaration",
                "method_definition",
                "lexical_declaration",
            ],
            import_kinds: &["import_statement", "export_statement"],
            call_kinds: &["call_expression", "new_expression"],
        }),
        "py" | "pyw" => Some(LangConfig {
            language_name: "python",
            ts_language: tree_sitter_python::LANGUAGE.into(),
            symbol_kinds: &["function_definition", "class_definition", "decorated_definition"],
            import_kinds: &["import_statement", "import_from_statement"],
            call_kinds: &["call"],
        }),
        "rs" => Some(LangConfig {
            language_name: "rust",
            ts_language: tree_sitter_rust::LANGUAGE.into(),
            symbol_kinds: &[
                "function_item",
                "struct_item",
                "enum_item",
                "trait_item",
                "impl_item",
                "mod_item",
            ],
            import_kinds: &["use_declaration"],
            call_kinds: &["call_expression"],
        }),
        "go" => Some(LangConfig {
            language_name: "go",
            ts_language: tree_sitter_go::LANGUAGE.into(),
            symbol_kinds: &["function_declaration", "method_declaration", "type_declaration"],
            import_kinds: &["import_spec"],
            call_kinds: &["call_expression"],
        }),
        "java" => Some(LangConfig {
            language_name: "java",
            ts_language: tree_sitter_java::LANGUAGE.into(),
            symbol_kinds: &[
                "class_declaration",
                "interface_declaration",
                "method_declaration",
                "enum_declaration",
            ],
            import_kinds: &["import_declaration"],
            call_kinds: &["method_invocation"],
        }),
        "c" | "h" => Some(LangConfig {
            language_name: "c",
            ts_language: tree_sitter_c::LANGUAGE.into(),
            symbol_kinds: &["function_definition", "struct_specifier", "enum_specifier"],
            import_kinds: &["preproc_include"],
            call_kinds: &["call_expression"],
        }),
        "cpp" | "cc" | "cxx" | "hpp" | "hxx" => Some(LangConfig {
            language_name: "cpp",
            ts_language: tree_sitter_cpp::LANGUAGE.into(),
            symbol_kinds: &[
                "function_definition",
                "class_specifier",
                "struct_specifier",
                "namespace_definition",
            ],
            import_kinds: &["preproc_include"],
            call_kinds: &["call_expression"],
        }),
        "cs" => Some(LangConfig {
            language_name: "c_sharp",
            ts_language: tree_sitter_c_sharp::LANGUAGE.into(),
            symbol_kinds: &[
                "class_declaration",
                "interface_declaration",
                "struct_declaration",
                "method_declaration",
            ],
            import_kinds: &["using_directive"],
            call_kinds: &["invocation_expression"],
        }),
        "json" | "jsonc" => Some(LangConfig {
            language_name: "json",
            ts_language: tree_sitter_json::LANGUAGE.into(),
            symbol_kinds: &[],
            import_kinds: &[],
            call_kinds: &[],
        }),
        _ => None,
    }
}

fn node_text<'a>(node: Node<'_>, source: &'a [u8]) -> Option<&'a str> {
    node.utf8_text(source).ok()
}

fn extract_quoted_target(text: &str) -> Option<String> {
    for quote in ['"', '\'', '`'] {
        if let Some(start) = text.find(quote) {
            let rest = &text[start + 1..];
            if let Some(end) = rest.find(quote) {
                let candidate = rest[..end].trim();
                if !candidate.is_empty() {
                    return Some(candidate.chars().take(160).collect());
                }
            }
        }
    }
    None
}

fn extract_symbol_name(node: Node<'_>, source: &[u8]) -> Option<String> {
    if let Some(by_name) = node.child_by_field_name("name") {
        if let Some(t) = node_text(by_name, source) {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    if let Some(declarator) = node.child_by_field_name("declarator") {
        if let Some(t) = node_text(declarator, source) {
            let ident: String = t
                .trim()
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '$')
                .collect();
            if !ident.is_empty() {
                return Some(ident);
            }
        }
    }
    let kind = node.kind();
    if kind == "lexical_declaration" {
        let mut cursor = node.walk();
        for child in node.named_children(&mut cursor) {
            if child.kind() == "variable_declarator" {
                if let Some(name_node) = child.child_by_field_name("name") {
                    if let Some(t) = node_text(name_node, source) {
                        let trimmed = t.trim();
                        if !trimmed.is_empty() {
                            return Some(trimmed.to_string());
                        }
                    }
                }
            }
        }
    }
    if kind == "type_declaration" {
        let mut cursor = node.walk();
        for child in node.named_children(&mut cursor) {
            if child.kind() == "type_spec" {
                if let Some(name_node) = child.child_by_field_name("name") {
                    if let Some(t) = node_text(name_node, source) {
                        let trimmed = t.trim();
                        if !trimmed.is_empty() {
                            return Some(trimmed.to_string());
                        }
                    }
                }
            }
        }
    }
    if kind == "impl_item" {
        if let Some(ty) = node.child_by_field_name("type") {
            if let Some(t) = node_text(ty, source) {
                return Some(format!("impl {}", t.trim()));
            }
        }
    }
    None
}

fn collect_ast<'a>(
    node: Node<'a>,
    source: &[u8],
    lines: &[&str],
    cfg: &LangConfig,
    enclosing_symbol: &str,
    symbols: &mut Vec<NativeSymbolSummary>,
    edges: &mut Vec<NativeEdgeSummary>,
    call_count: &mut usize,
) {
    let kind = node.kind();
    let mut current_enclosing = enclosing_symbol.to_string();

    if cfg.symbol_kinds.contains(&kind) {
        if let Some(name) = extract_symbol_name(node, source) {
            let start_line = (node.start_position().row as u32).saturating_add(1);
            let end_line = ((node.end_position().row as u32).saturating_add(1)).max(start_line);
            let sig = lines
                .get((start_line - 1) as usize)
                .map(|l| l.trim().chars().take(140).collect::<String>());
            let normalized_kind = kind
                .trim_end_matches("_declaration")
                .trim_end_matches("_definition")
                .trim_end_matches("_item")
                .to_string();
            current_enclosing = name.clone();
            symbols.push(NativeSymbolSummary {
                name,
                kind: normalized_kind,
                line: start_line,
                end_line,
                signature: sig.filter(|s| !s.is_empty()),
            });
        }
    } else if cfg.import_kinds.contains(&kind) {
        let line = (node.start_position().row as u32).saturating_add(1);
        if let Some(txt) = node_text(node, source) {
            let compact: String = txt.split_whitespace().collect::<Vec<_>>().join(" ");
            let target = extract_quoted_target(&compact)
                .unwrap_or_else(|| compact.chars().take(120).collect());
            if !target.is_empty() {
                edges.push(NativeEdgeSummary {
                    edge_kind: if kind == "export_statement" {
                        "export".to_string()
                    } else {
                        "import".to_string()
                    },
                    from_symbol: String::new(),
                    to_target: target,
                    line,
                });
            }
        }
    } else if cfg.call_kinds.contains(&kind) && *call_count < 160 {
        let line = (node.start_position().row as u32).saturating_add(1);
        let fn_node = node
            .child_by_field_name("function")
            .or_else(|| node.named_child(0));
        if let Some(target_txt) = fn_node.and_then(|n| node_text(n, source)) {
            let call_name: String = target_txt
                .trim()
                .split('(')
                .next()
                .unwrap_or("")
                .chars()
                .take(90)
                .collect();
            if call_name.len() >= 2 {
                *call_count += 1;
                edges.push(NativeEdgeSummary {
                    edge_kind: "call".to_string(),
                    from_symbol: current_enclosing.clone(),
                    to_target: call_name,
                    line,
                });
            }
        }
    }

    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        collect_ast(
            child,
            source,
            lines,
            cfg,
            &current_enclosing,
            symbols,
            edges,
            call_count,
        );
    }
}

pub fn parse_file_symbols_sync(rel_path: &str, content: &str) -> NativeParsedCodeResult {
    let ext = Path::new(rel_path)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let Some(cfg) = config_for_extension(&ext) else {
        return NativeParsedCodeResult {
            language: if ext.is_empty() { "text".to_string() } else { ext },
            ast_parsed: false,
            symbols: Vec::new(),
            edges: Vec::new(),
        };
    };

    let mut parser = Parser::new();
    if parser.set_language(&cfg.ts_language).is_err() {
        return NativeParsedCodeResult {
            language: cfg.language_name.to_string(),
            ast_parsed: false,
            symbols: Vec::new(),
            edges: Vec::new(),
        };
    }

    let Some(tree) = parser.parse(content, None) else {
        return NativeParsedCodeResult {
            language: cfg.language_name.to_string(),
            ast_parsed: false,
            symbols: Vec::new(),
            edges: Vec::new(),
        };
    };

    let lines: Vec<&str> = content.lines().collect();
    let mut symbols = Vec::new();
    let mut edges = Vec::new();
    let mut call_count = 0usize;
    collect_ast(
        tree.root_node(),
        content.as_bytes(),
        &lines,
        &cfg,
        "",
        &mut symbols,
        &mut edges,
        &mut call_count,
    );

    NativeParsedCodeResult {
        language: cfg.language_name.to_string(),
        ast_parsed: true,
        symbols,
        edges,
    }
}
