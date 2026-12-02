/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/registry/common/platform.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import * as Assert from "../../../base/common/assert.js";
import * as Types from "../../../base/common/types.js";

export interface IRegistry {
  add(id: string, data: unknown): void;
  knows(id: string): boolean;
  as<T>(id: string): T;
}

class RegistryImpl implements IRegistry {
  private readonly data = new Map<string, unknown>();

  public add(id: string, data: unknown): void {
    Assert.ok(Types.isString(id));
    Assert.ok(Types.isObject(data));
    Assert.ok(!this.data.has(id), "There is already an extension with this id");
    this.data.set(id, data);
  }

  public knows(id: string): boolean {
    return this.data.has(id);
  }

  public as<T>(id: string): T {
    return (this.data.get(id) || null) as T;
  }

  public dispose(): void {
    this.data.forEach((value) => {
      if (value && typeof value === "object" && "dispose" in value && typeof (value as { dispose?: unknown }).dispose === "function") {
        (value as { dispose: () => void }).dispose();
      }
    });
    this.data.clear();
  }
}

export const Registry: IRegistry = new RegistryImpl();
