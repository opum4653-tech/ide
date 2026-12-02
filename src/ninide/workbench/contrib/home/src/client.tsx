/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import type { SlotMap, UiRuntimeContext } from "@ninide/ui-slots";

export interface HomeProviderProps {
  children: ReactNode;
}

export function HomeProvider({ children }: HomeProviderProps) {
  return <>{children}</>;
}

declare module "@ninide/ui-slots" {
  interface SlotMap {
    /**
     * @deprecated 用 `home`(single, session-maybe)—— 本产品外壳走的是那一个。
     *
     * 首页整页已经有 `home` 槽(`AppShell` 消费,`@ninide/ui-settings` 的
     * `HomePage` 注册为默认实现)。`home.page` 描述的是同一块 UI,但本仓里
     * **没有任何消费者** —— 两个名字描述同一块区域,只会让插件作者注册到一个
     * 永远不渲染的槽上。保留声明只是为了不破坏已有第三方插件的类型引用。
     */
    "home.page": {
      kind: "single";
      scope: "root";
      owner: object;
    };

  }
}

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers: Array<() => void> = [];
  void ctx;
  return () => {
    for (const d of disposers) d();
  };
}
