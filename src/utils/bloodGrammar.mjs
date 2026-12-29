// A small TextMate grammar so Shiki can highlight Blood code blocks in posts.
export const bloodLanguage = {
    name: "blood",
    scopeName: "source.blood",
    patterns: [
        { include: "#comments" },
        { include: "#strings" },
        { include: "#attributes" },
        { include: "#definitions" },
        { include: "#keywords" },
        { include: "#numbers" },
        { include: "#types" },
        { include: "#variants" },
        { include: "#calls" },
    ],
    repository: {
        comments: {
            patterns: [
                { name: "comment.line.documentation.blood", match: "///.*$" },
                { name: "comment.line.double-slash.blood", match: "//.*$" },
            ],
        },
        strings: {
            patterns: [
                {
                    name: "string.quoted.triple.blood",
                    begin: '"""',
                    end: '"""',
                    patterns: [{ include: "#interpolation" }],
                },
                {
                    name: "string.quoted.double.blood",
                    begin: '"',
                    end: '"',
                    patterns: [
                        { name: "constant.character.escape.blood", match: "\\\\." },
                        { include: "#interpolation" },
                    ],
                },
                { name: "string.quoted.single.blood", match: "'(?:\\\\.|[^'\\\\])'" },
            ],
        },
        interpolation: {
            patterns: [
                {
                    name: "meta.interpolation.blood",
                    begin: "\\$\\{",
                    end: "\\}",
                    beginCaptures: { 0: { name: "punctuation.section.interpolation.begin.blood" } },
                    endCaptures: { 0: { name: "punctuation.section.interpolation.end.blood" } },
                    patterns: [{ include: "$self" }],
                },
                { name: "variable.other.interpolated.blood", match: "\\$[A-Za-z_][A-Za-z0-9_]*" },
            ],
        },
        attributes: {
            name: "entity.other.attribute-name.blood",
            match: "@[A-Za-z_][A-Za-z0-9_.]*",
        },
        definitions: {
            match: "\\b(fn)\\s+(?:([A-Z][A-Za-z0-9_]*)\\.)?([a-z_][A-Za-z0-9_]*)",
            captures: {
                1: { name: "keyword.other.blood" },
                2: { name: "entity.name.type.blood" },
                3: { name: "entity.name.function.blood" },
            },
        },
        keywords: {
            patterns: [
                {
                    name: "keyword.control.blood",
                    match: "\\b(if|else|match|for|in|while|loop|break|continue|return|fail|try|catch|defer|errdefer|is|assert|test)\\b",
                },
                {
                    name: "keyword.other.blood",
                    match: "\\b(namespace|fn|let|const|struct|enum|service|layer|bundle|trait|impl|type|provide|needs|fails|requires|ensures|where|linear|view)\\b",
                },
                { name: "storage.modifier.blood", match: "\\b(pub|priv|mut|move)\\b" },
                { name: "constant.language.blood", match: "\\b(true|false|self)\\b" },
            ],
        },
        numbers: {
            name: "constant.numeric.blood",
            match: "\\b(?:0x[0-9a-fA-F_]+|[0-9][0-9_]*)\\b",
        },
        types: {
            patterns: [
                {
                    name: "support.type.primitive.blood",
                    match: "\\b(u8|u16|u32|u64|i8|i16|i32|i64|f16|f32|f64|bool|str)\\b",
                },
                { name: "entity.name.type.blood", match: "\\b[A-Z][A-Za-z0-9_]*\\b" },
            ],
        },
        variants: {
            name: "constant.other.variant.blood",
            match: "(?<![A-Za-z0-9_])\\.[A-Z][A-Za-z0-9_]*",
        },
        calls: {
            name: "entity.name.function.call.blood",
            match: "\\b[a-z_][A-Za-z0-9_]*(?=\\s*\\()",
        },
    },
};
