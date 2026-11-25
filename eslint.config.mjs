// @ts-check
 















import tseslint from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import importPlugin from "eslint-plugin-import";
import sheriff from "@softarc/eslint-plugin-sheriff";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/out/**",
      "**/dist/**",
      "**/.worktrees/**",
      "**/build/**",
      "apps/**",
       
       
      "scripts/**/_*.mjs",
    ],
  },
  {
    files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tseslint,
      import: importPlugin,
      sheriff,
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
      react,
    },
    settings: {
      react: { version: "18.3" },
      "import/resolver": {
        typescript: { alwaysTryTypes: true, project: ["./tsconfig.json", "./electron/tsconfig.json"] },
        node: { extensions: [".js", ".ts", ".tsx"] },
      },
    },
    rules: {
       
      "@typescript-eslint/no-explicit-any": "warn",  
      "@typescript-eslint/no-non-null-assertion": "warn",  
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-misused-promises": "off",  
      "@typescript-eslint/ban-ts-comment": "off",  
       
      "import/order": [
        "warn",
        {
          groups: ["builtin", "external", "internal", "parent", "sibling", "index", "type"],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
      "import/no-cycle": ["warn", { maxDepth: 5 }],
      "import/no-self-import": "error",
      "import/no-useless-path-segments": "warn",
       
       
       
       
       
      "react-hooks/rules-of-hooks": "warn",
      "react-hooks/exhaustive-deps": "warn",
      "jsx-a11y/media-has-caption": "warn",
      "react/no-danger": "warn",
       
       
      // eslint-disable 注释因此指向一个几乎不存在的规则集 —— 无障碍实际上
       
       
      ...jsxA11y.flatConfigs.recommended.rules,
       
       
       
       
       
       
      "jsx-a11y/no-autofocus": "off",
       
       
       
       
       
       
       
      "jsx-a11y/no-noninteractive-tabindex": [
        "error",
        { tags: [], roles: ["separator"], allowExpressionValues: true },
      ],
       
       
       
       
       
      "jsx-a11y/no-redundant-roles": [
        "error",
        { nav: ["navigation"], ul: ["list"], ol: ["list"] },
      ],
       
       
       
       
       
       
       
       
       
       
       
       
       
       
       
       
       
       
       
       
      "sheriff/dependency-rule": "warn",
      "sheriff/deep-import": "warn",
      "sheriff/encapsulation": "warn",
    },
  },
  {
     
     
     
     
     
     
     
     
     
     
     
     
     
     
    files: [
      "src/ninide/workbench/ui/ninide-ui-primitives/src/components/Resizable.tsx",
      "src/ninide/workbench/ui/ninide-ui-conversation/src/canvas/CanvasPanel.tsx",
    ],
    rules: {
       
       
       
       
       
       
      "jsx-a11y/no-noninteractive-element-interactions": [
        "error",
        {
          div: ["onKeyDown", "onPointerDown", "onPointerMove", "onPointerUp", "onPointerCancel"],
          handlers: [
            "onFocus", "onBlur", "onLoad", "onError",
            "onKeyDown", "onKeyPress", "onKeyUp",
            "onClick", "onContextMenu", "onDblClick", "onDoubleClick",
            "onDrag", "onDragEnd", "onDragEnter", "onDragExit", "onDragLeave",
            "onDragOver", "onDragStart", "onDrop",
            "onMouseDown", "onMouseEnter", "onMouseLeave", "onMouseMove",
            "onMouseOut", "onMouseOver", "onMouseUp",
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.mjs", "**/*.cjs", "**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["**/*.test.ts", "**/*.test.tsx", "**/__tests__/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",  
      "@typescript-eslint/no-non-null-assertion": "off",  
    },
  },
];
