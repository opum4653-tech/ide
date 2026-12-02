/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Menu, Search, Bell, User, Folder } from "lucide-react";
import { localize } from "@ninide/nls";
import { openOne } from "@ninide/platform/electron-api";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";

export function HomeHeader() {
  const [searchOpen, setSearchOpen] = useState(false);

  const handleOpenSettings = () => {
    openOne({
      title: localize("homeHeader.selectWorkspaceTitle", "Select Workspace"),
      defaultPath: "",
      directory: true,
      canCreateDirectories: true,
    }).then((path: string | null) => {
      if (path) {
        console.log("Opened workspace directory:", path);
      }
    });
  };

  return (
    <header className="home-header">
      <div className="home-header__left">
        <button className="home-header__menu-btn" aria-label={localize("homeHeader.menuAria", "Menu")}>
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
            <span>{localize("homeHeader.searchPlaceholder", "Search sessions or skills...")}</span>
          </button>
        </div>
      </div>

      <div className="home-header__right">
        <button className="home-header__action-btn" aria-label={localize("homeHeader.notificationsAria", "Notifications")}>
          <Bell size={20} />
        </button>
        
        <button className="home-header__action-btn" aria-label={localize("homeHeader.userAria", "Account")}>
          <User size={20} />
        </button>

        <button 
          className="home-header__action-btn home-header__directory-btn"
          onClick={handleOpenSettings}
          title={localize("homeHeader.switchWorkspaceTitle", "Switch workspace folder")}
        >
          <Folder size={18} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
