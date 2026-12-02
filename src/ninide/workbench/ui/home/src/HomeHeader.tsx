/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Menu, Search, Bell, User, Folder } from "lucide-react";
import { openOne } from "@/lib/platform/electronApi";
import { APP_BRAND_NAME } from "@/lib/platform/appVersion";

export function HomeHeader() {
  const [searchOpen, setSearchOpen] = useState(false);

  const handleOpenSettings = () => {
    openOne({
      title: "设置",
      defaultPath: "",
      directory: true,
      canCreateDirectories: true,
    }).then((path: string | null) => {
      if (path) {
        console.log("打开工作目录:", path);
      }
    });
  };

  return (
    <header className="home-header">
      <div className="home-header__left">
        <button className="home-header__menu-btn" aria-label="菜单">
          <Menu size={24} />
        </button>
        
        <div className="home-header__logo">
          <span className="home-header__logo-text">{APP_BRAND_NAME}</span>
        </div>
      </div>

      <div className="home-header__center">
        <div className={`home-header__search ${searchOpen ? "open" : ""}`}>
          <button 
            className="home-header__search-trigger"
            onClick={() => setSearchOpen(true)}
          >
            <Search size={18} />
            <span>搜索会话或技能...</span>
          </button>
        </div>
      </div>

      <div className="home-header__right">
        <button className="home-header__action-btn" aria-label="通知">
          <Bell size={20} />
        </button>
        
        <button className="home-header__action-btn" aria-label="用户">
          <User size={20} />
        </button>

        <button 
          className="home-header__action-btn home-header__directory-btn"
          onClick={handleOpenSettings}
          title="切换工作目录"
        >
          <Folder size={18} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
