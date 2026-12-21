import { Component, ElementRef, HostListener, computed, effect, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { DestroyRef } from '@angular/core';
import { AuthService } from '../core/auth/auth.service';
import { AppPage, canAccessPage, homePath } from '../core/auth/navigation-access';
import { AccountSettingsService } from '../core/account/account-settings.service';
import { LocaleService } from '../core/i18n/locale.service';
import { ThemeService, Theme } from '../core/theme/theme.service';
import { SupportedLang } from '../core/i18n/locale.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoModule],
  template: `
    <a class="skip-to-main" href="#main-content">{{ 'shell.skipToMain' | transloco }}</a>

    <div
      class="shell-layout"
      [attr.data-sidebar-open]="sidebarOpen()"
      [attr.data-sidebar-collapsed]="sidebarCollapsed()"
    >
      <!-- ── Top bar ────────────────────────────────────────────────── -->
      <header class="shell-topbar" role="banner">
        <button
          class="topbar-menu-toggle"
          type="button"
          (click)="toggleSidebar()"
          [attr.aria-expanded]="menuExpanded()"
          aria-controls="shell-sidebar"
          [attr.aria-label]="menuToggleLabel() | transloco"
        >
          <span class="icon-hamburger" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </span>
        </button>

        <a
          class="topbar-brand"
          [routerLink]="homeLink()"
          [attr.aria-label]="'shell.brandHome' | transloco"
        >
          <span class="brand-logo" aria-hidden="true">
            <img class="brand-logo__light" src="brand/advansys-logo.svg" alt="" width="148" height="30" />
            <img class="brand-logo__inverse" src="brand/advansys-logo-inverse.png" alt="" width="148" height="37" />
          </span>
          <span class="brand-divider" aria-hidden="true"></span>
          <span class="brand-product__module" lang="en">{{ 'shell.appName' | transloco }}</span>
        </a>

        <nav class="topbar-actions" aria-label="{{ 'shell.toolbarNav' | transloco }}">
          <!-- Theme toggle: light / dark -->
          <button
            type="button"
            class="topbar-icon-btn has-tooltip"
            role="switch"
            [attr.aria-checked]="theme.theme() === 'dark'"
            [attr.aria-label]="'shell.toggleTheme' | transloco"
            [attr.data-tooltip]="(theme.theme() === 'dark' ? 'shell.switchToLight' : 'shell.switchToDark') | transloco"
            (click)="toggleTheme()"
          >
            <span class="toggle-icon" aria-hidden="true" [class.toggle-icon--dark]="theme.theme() === 'dark'">
              @if (theme.theme() === 'dark') {
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
              } @else {
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
              }
            </span>
          </button>

          <!-- Language toggle: English / Arabic -->
          <button
            type="button"
            class="topbar-icon-btn topbar-lang-btn has-tooltip"
            [attr.aria-label]="'shell.switchLanguage' | transloco: { language: nextLanguageLabel() }"
            [attr.data-tooltip]="'shell.switchLanguage' | transloco: { language: nextLanguageLabel() }"
            (click)="toggleLanguage()"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z" /></svg>
            <span class="lang-code" [attr.lang]="nextLanguage()">{{ locale.lang() === 'en' ? 'ع' : 'EN' }}</span>
          </button>

          <!-- Account -->
          @if (auth.isAuthenticated()) {
            <div class="account" #accountMenu>
              <button
                type="button"
                class="avatar-btn"
                #avatarButton
                [attr.aria-expanded]="accountOpen()"
                aria-haspopup="menu"
                aria-controls="account-dropdown"
                [attr.aria-label]="'shell.accountMenu' | transloco: { name: userName() }"
                (click)="toggleAccountMenu()"
                (keydown.arrowdown)="openAccountMenu($event)"
              >
                <span class="avatar" aria-hidden="true">{{ initials() }}</span>
              </button>

              @if (accountOpen()) {
                <div
                  id="account-dropdown"
                  class="account-dropdown"
                  role="menu"
                  [attr.aria-label]="'shell.account' | transloco"
                  (keydown)="onMenuKeydown($event)"
                >
                  <div class="account-identity" role="none">
                    <span class="avatar avatar--large" aria-hidden="true">{{ initials() }}</span>
                    <span class="account-identity__text">
                      <span class="account-identity__label">{{ 'shell.account' | transloco }}</span>
                      <strong class="account-identity__name">{{ userName() }}</strong>
                    </span>
                  </div>

                  <a
                    routerLink="/settings"
                    class="account-item"
                    role="menuitem"
                    (click)="closeAccountMenu()"
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg>
                    <span>{{ 'shell.settings' | transloco }}</span>
                  </a>

                  <button
                    type="button"
                    class="account-item"
                    role="menuitem"
                    [attr.aria-expanded]="settingsOpen()"
                    aria-controls="account-settings"
                    (click)="settingsOpen.set(!settingsOpen())"
                  >
                    <span>{{ 'shell.appearance' | transloco }}</span>
                    <svg class="account-item__chevron" [class.account-item__chevron--open]="settingsOpen()" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </button>

                  @if (settingsOpen()) {
                    <div id="account-settings" class="account-settings" role="group" [attr.aria-label]="'shell.appearance' | transloco">
                      <span class="account-settings__label">{{ 'shell.appearance' | transloco }}</span>
                      @for (t of theme.availableThemes; track t.value) {
                        <button
                          type="button"
                          class="account-item account-item--option"
                          role="menuitemradio"
                          [attr.aria-checked]="theme.theme() === t.value"
                          (click)="theme.setTheme(t.value)"
                        >
                          <span class="option-check" aria-hidden="true">
                            @if (theme.theme() === t.value) {
                              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                            }
                          </span>
                          <span>{{ themeLabel(t.value) | transloco }}</span>
                        </button>
                      }
                    </div>
                  }

                  <div class="account-separator" role="separator"></div>

                  <button
                    type="button"
                    class="account-item account-item--logout"
                    role="menuitem"
                    (click)="logout()"
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
                    <span>{{ 'shell.logout' | transloco }}</span>
                  </button>
                </div>
              }
            </div>
          } @else if (auth.isConfigured()) {
            <button
              type="button"
              class="topbar-btn topbar-btn--auth topbar-btn--primary"
              (click)="auth.login()"
            >{{ 'shell.login' | transloco }}</button>
          }
        </nav>
      </header>

      @if (sidebarOpen()) {
        <button
          type="button"
          class="sidebar-backdrop"
          (click)="closeSidebar()"
          [attr.aria-label]="'shell.toggleNav' | transloco"
        ></button>
      }

      <!-- ── Sidebar ───────────────────────────────────────────────── -->
      <nav
        id="shell-sidebar"
        class="shell-sidebar"
        aria-label="{{ 'shell.mainNav' | transloco }}"
      >
        <ul class="sidebar-nav-list" role="list">

          <!-- ── Executive section ─────────────────────────────────── -->
          @if (canAccess('executive')) {
          <li class="sidebar-section-label" aria-hidden="true">
            {{ 'shell.sections.executive' | transloco }}
          </li>
          <li>
            <a
              routerLink="/executive"
              routerLinkActive="active"
              class="sidebar-nav-link"
              (click)="closeSidebar()"
              [attr.aria-label]="'executive.title' | transloco"
              [attr.title]="collapsedTooltip('executive.title')"
            >
              <span class="nav-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5M4 19h16M8 16v-5M12 16V8M16 16v-3" /></svg>
              </span>
              <span class="nav-label">{{ 'executive.title' | transloco }}</span>
            </a>
          </li>
          }

          <!-- ── I2P section ───────────────────────────────────────── -->
          <!-- Links hidden when user lacks the minimum required role.    -->
          <!-- When OIDC is not configured, canShowI2p() is true.         -->
          @if (canAccess('integration-health') || canAccess('platform-health') || canAccess('exchanges') || canAccess('connectors')) {
            <li class="sidebar-section-label" aria-hidden="true">
              {{ 'shell.sections.i2p' | transloco }}
            </li>
            @if (canAccess('integration-health')) {
            <li>
              <a
                routerLink="/i2p/health"
                routerLinkActive="active"
                class="sidebar-nav-link"
                (click)="closeSidebar()"
                [attr.aria-label]="'i2p.health.title' | transloco"
                [attr.title]="collapsedTooltip('i2p.health.title')"
              >
                <span class="nav-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6M10.5 6.5l1-1a4 4 0 0 1 5.7 5.7l-1 1M13.5 17.5l-1 1a4 4 0 0 1-5.7-5.7l1-1" /></svg>
                </span>
                <span class="nav-label">{{ 'i2p.health.title' | transloco }}</span>
              </a>
            </li>
            }
            @if (canAccess('platform-health')) {
            <li>
              <a
                routerLink="/i2p/platform-health"
                routerLinkActive="active"
                class="sidebar-nav-link"
                (click)="closeSidebar()"
                [attr.aria-label]="'i2p.platformHealth.title' | transloco"
                [attr.title]="collapsedTooltip('i2p.platformHealth.title')"
              >
                <span class="nav-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2-5 4 10 2-5h6" /></svg>
                </span>
                <span class="nav-label">{{ 'i2p.platformHealth.title' | transloco }}</span>
              </a>
            </li>
            }
            @if (canAccess('exchanges')) {
              <li>
                <a
                  routerLink="/i2p/exchanges"
                  routerLinkActive="active"
                  class="sidebar-nav-link"
                  (click)="closeSidebar()"
                  [attr.aria-label]="'i2p.exchanges.title' | transloco"
                  [attr.title]="collapsedTooltip('i2p.exchanges.title')"
                >
                  <span class="nav-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3" /></svg>
                  </span>
                  <span class="nav-label">{{ 'i2p.exchanges.title' | transloco }}</span>
                </a>
              </li>
            }
            @if (canAccess('connectors')) {
            <li>
              <a
                routerLink="/i2p/connectors"
                routerLinkActive="active"
                [routerLinkActiveOptions]="{ exact: false }"
                class="sidebar-nav-link"
                (click)="closeSidebar()"
                [attr.aria-label]="'shell.sections.connectors' | transloco"
                [attr.title]="collapsedTooltip('shell.sections.connectors')"
              >
                <span class="nav-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v5" /></svg>
                </span>
                <span class="nav-label">{{ 'shell.sections.connectors' | transloco }}</span>
              </a>
            </li>
            }
          }

          <!-- ── Design tools section ──────────────────────────────── -->
          <li class="sidebar-section-label" aria-hidden="true">
            {{ 'shell.sections.design' | transloco }}
          </li>
          <li>
            <a
              routerLink="/symbol-designer"
              routerLinkActive="active"
              class="sidebar-nav-link"
              (click)="closeSidebar()"
              [attr.aria-label]="'symbolDesigner.title' | transloco"
              [attr.title]="collapsedTooltip('symbolDesigner.title')"
            >
              <span class="nav-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" /></svg>
              </span>
              <span class="nav-label">{{ 'symbolDesigner.title' | transloco }}</span>
            </a>
          </li>
        </ul>
      </nav>

      <!-- ── Main content ──────────────────────────────────────────── -->
      <main id="main-content" class="shell-main" role="main">
        <!-- Local platform login warning hidden on request.
        @if (!auth.isConfigured() && auth.isAuthenticated()) {
          <div class="shell-banner" role="status">
            {{ 'shell.authUnconfiguredBanner' | transloco }}
          </div>
        }
        -->
        <router-outlet />
      </main>
    </div>
  `,
  styles: [`
    .shell-layout {
      display: grid;
      grid-template-areas:
        "topbar topbar"
        "sidebar main";
      grid-template-columns: 240px minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      min-height: 100dvh;
    }

    .shell-topbar {
      grid-area: topbar;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 0.75rem;
      min-height: 64px;
      padding: 0.4rem 1.25rem;
      background: var(--surface-card);
      border-bottom: 1px solid var(--surface-border);
      box-shadow: inset 0 -3px 0 var(--surface-inverse);
      position: sticky;
      top: 0;
      z-index: 100;
    }

    .topbar-brand {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      flex: 1 1 auto;
      min-width: 0;
      font-size: 0.9375rem;
      color: var(--heading-color, var(--text-color));
      white-space: nowrap;
      text-decoration: none;
      border-radius: var(--radius-sm, 4px);
      transition: opacity var(--motion-fast, 150ms) ease;
    }

    .topbar-brand:hover {
      opacity: 0.85;
    }

    .brand-logo {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
    }

    .brand-logo img {
      display: block;
      width: auto;
      height: 34px;
      max-width: 170px;
      object-fit: contain;
    }

    .brand-logo img.brand-logo__inverse {
      display: none;
    }

    :host-context([data-theme='dark']) .brand-logo img.brand-logo__light,
    :host-context([data-theme='high-contrast']) .brand-logo img.brand-logo__light {
      display: none;
    }

    :host-context([data-theme='dark']) .brand-logo img.brand-logo__inverse,
    :host-context([data-theme='high-contrast']) .brand-logo img.brand-logo__inverse {
      display: block;
    }

    .brand-divider {
      width: 1px;
      height: 28px;
      background: var(--surface-border);
      flex-shrink: 0;
    }

    .brand-product__module {
      color: var(--heading-color, var(--text-color));
      font-size: 1.125rem;
      font-weight: 700;
      letter-spacing: 0.06em;
    }

    .topbar-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 0.5rem;
      min-width: 0;
      margin-inline-start: auto;
    }

    .topbar-btn {
      min-height: 2rem;
      padding: 0.25rem 0.6rem;
      border: none;
      background: transparent;
      color: var(--text-color-secondary);
      border-radius: var(--radius-sm, 4px);
      cursor: pointer;
      font-size: 0.8125rem;
      font-weight: 500;
      transition: background var(--motion-fast, 0.15s), color var(--motion-fast, 0.15s);

      &:hover {
        background: var(--surface-hover);
        color: var(--text-color);
      }

      &.active {
        background: var(--surface-inverse);
        color: var(--surface-inverse-text);
      }
    }

    .topbar-btn--auth {
      border: 1px solid var(--surface-border);
      color: var(--text-color);
    }

    .topbar-btn--primary {
      background: var(--primary-color);
      border-color: var(--primary-color);
      color: var(--primary-color-text);
    }

    .topbar-user {
      max-width: 10rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.8125rem;
      color: var(--text-color-secondary);
    }

    .sidebar-backdrop {
      display: none;
    }

    .topbar-menu-toggle {
      display: inline-flex;
      min-width: 2.5rem;
      min-height: 2.5rem;
      padding: 0.25rem 0.5rem;
      border: none;
      background: transparent;
      cursor: pointer;
      font-size: 1.25rem;
      color: var(--text-color);
    }

    .shell-sidebar {
      grid-area: sidebar;
      background: var(--surface-section);
      border-inline-end: 1px solid var(--surface-border);
      padding: 1rem 0;
      overflow-y: auto;
    }

    .sidebar-nav-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .shell-sidebar {
      background: var(--surface-section);
    }

    .sidebar-section-label {
      padding: 1rem 1.25rem 0.35rem;
      font-size: 0.6875rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--text-muted);
    }

    .sidebar-nav-link {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin: 0.1rem 0.6rem;
      padding: 0.6rem 0.75rem;
      border-radius: var(--radius-md, 6px);
      border-inline-start: 3px solid transparent;
      text-decoration: none;
      color: var(--heading-color, var(--text-color));
      font-size: 0.9rem;
      font-weight: 500;
      transition: background var(--motion-fast, 0.15s), color var(--motion-fast, 0.15s), transform var(--motion-fast, 0.15s);

      &:hover {
        background: var(--surface-hover);
        color: var(--heading-color, var(--text-color));
        transform: translateX(2px);
      }

      [dir='rtl'] &:hover {
        transform: translateX(-2px);
      }

      &.active {
        background: var(--primary-selected, var(--surface-hover));
        border-inline-start-color: var(--primary-color);
        color: var(--primary-color);
        font-weight: 600;
      }
    }

    .nav-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.25rem;
      height: 1.25rem;
      text-align: center;
      flex-shrink: 0;
    }

    .nav-icon svg {
      width: 1.15rem;
      height: 1.15rem;
    }

    .icon-hamburger {
      display: inline-flex;
      align-items: center;
    }

    .shell-main {
      grid-area: main;
      min-width: 0;
      padding: 1.5rem;
      overflow-x: hidden;
      overflow-y: auto;
      background: var(--surface-ground);
    }

    .shell-main > * {
      display: block;
      width: 100%;
      max-width: 120rem;
      margin-inline: auto;
    }

    .shell-main > router-outlet + * {
      animation: page-enter 220ms ease-out;
    }

    @keyframes page-enter {
      from {
        opacity: 0;
        transform: translateY(6px);
      }
      to {
        opacity: 1;
        transform: none;
      }
    }

    .shell-main > app-symbol-designer-page {
      max-width: none;
    }

    .shell-banner {
      margin-block-end: 1rem;
      padding: 0.75rem 1rem;
      border: 1px solid var(--surface-border);
      border-inline-start: 4px solid var(--primary-color);
      background: var(--surface-card);
      color: var(--text-color);
      font-size: 0.875rem;
      line-height: 1.4;
    }

    @media (min-width: 1920px) {
      .shell-layout {
        grid-template-columns: 280px minmax(0, 1fr);
      }

      .shell-main {
        padding: 2rem 2.5rem;
      }

      .sidebar-nav-link {
        padding-block: 0.75rem;
        font-size: 1rem;
      }
    }

    @media (min-width: 2560px) {
      .shell-main > * {
        max-width: 140rem;
      }

      .shell-main > app-symbol-designer-page {
        max-width: none;
      }
    }

    /* Responsive: collapse sidebar on small screens */
    @media (max-width: 768px) {
      .shell-layout {
        grid-template-areas:
          "topbar"
          "main";
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto 1fr;
      }

      .topbar-menu-toggle {
        display: inline-flex;
      }

      .shell-main {
        padding: 1rem;
      }

      .sidebar-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 98;
        border: 0;
        padding: 0;
        background: rgba(15, 23, 42, 0.45);
        cursor: pointer;
      }

      .shell-sidebar {
        display: none;
        position: fixed;
        inset-block: 0;
        inset-inline-start: 0;
        width: min(17rem, 85vw);
        padding-top: 4.5rem;
        z-index: 99;
        box-shadow: 2px 0 8px rgba(0,0,0,0.15);
      }

      .shell-layout[data-sidebar-open="true"] .shell-sidebar {
        display: block;
      }
    }

    @media (max-width: 560px) {
      .shell-topbar {
        gap: 0.35rem;
        padding: 0.35rem 0.5rem;
      }

      .topbar-brand {
        font-size: 0.875rem;
        gap: 0.5rem;
      }

      .brand-logo img {
        height: 26px;
        max-width: 118px;
      }

      .brand-logo img {
        height: 24px;
        max-width: 112px;
      }

      .brand-divider {
        height: 22px;
      }

      .brand-product__module {
        font-size: 0.9375rem;
      }

      .topbar-actions {
        gap: 0.3rem;
      }

      .topbar-icon-btn {
        min-width: 2.25rem;
        height: 2.25rem;
        padding: 0 0.45rem;
      }

      .avatar {
        width: 2rem;
        height: 2rem;
      }

      .shell-main {
        padding: 0.75rem;
      }
    }

    @media (max-width: 340px) {
      .topbar-brand {
        font-size: 0.8125rem;
      }
    }
  `],
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly locale = inject(LocaleService);
  protected readonly theme = inject(ThemeService);
  private readonly accountSettings = inject(AccountSettingsService);

  private readonly router = inject(Router);

  private static readonly collapsedStorageKey = 'platform.ui.sidebarCollapsed';
  private static readonly mobileQuery = '(max-width: 768px)';

  protected readonly sidebarOpen = signal(false);
  protected readonly sidebarCollapsed = signal(this.readCollapsedPreference());
  protected readonly isMobile = signal(false);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly menuExpanded = computed(() =>
    this.isMobile() ? this.sidebarOpen() : !this.sidebarCollapsed()
  );

  protected readonly menuToggleLabel = computed(() => {
    if (this.isMobile()) {
      return 'shell.toggleNav';
    }
    return this.sidebarCollapsed() ? 'shell.expandSidebar' : 'shell.collapseSidebar';
  });

  protected readonly accountOpen = signal(false);
  protected readonly settingsOpen = signal(false);
  private readonly accountMenu = viewChild<ElementRef<HTMLElement>>('accountMenu');
  private readonly avatarButton = viewChild<ElementRef<HTMLButtonElement>>('avatarButton');

  protected readonly userName = computed(() =>
    this.accountSettings.account()?.displayName || this.auth.currentUserName() || ''
  );

  protected readonly homeLink = computed(() => homePath(this.auth));

  protected readonly initials = computed(() => {
    const name = this.userName().trim();
    if (!name) {
      return '?';
    }
    const parts = name.split(/[\s._-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return (Array.from(parts[0])[0] + Array.from(parts[parts.length - 1])[0]).toLocaleUpperCase();
    }
    return Array.from(parts[0] ?? name).slice(0, 2).join('').toLocaleUpperCase();
  });

  constructor() {
    effect(() => {
      const collapsed = this.accountSettings.sidebarCollapsed();
      if (collapsed !== null) {
        this.sidebarCollapsed.set(collapsed);
      }
    });

    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        this.closeSidebar();
        this.closeAccountMenu();
      });

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const query = window.matchMedia(ShellComponent.mobileQuery);
      const update = () => this.isMobile.set(query.matches);
      update();
      query.addEventListener('change', update);
      this.destroyRef.onDestroy(() => query.removeEventListener('change', update));
    }
  }

  private readCollapsedPreference(): boolean {
    try {
      return localStorage.getItem(ShellComponent.collapsedStorageKey) === 'true';
    } catch {
      return false;
    }
  }

  private setCollapsed(collapsed: boolean): void {
    this.sidebarCollapsed.set(collapsed);
    try {
      localStorage.setItem(ShellComponent.collapsedStorageKey, String(collapsed));
    } catch {
      // localStorage may be unavailable; the choice still applies for this visit.
    }
    this.accountSettings.saveSidebarCollapsed(collapsed);
  }

  protected canAccess(page: AppPage): boolean {
    return canAccessPage(this.auth, page);
  }

  /** Native tooltip for icon-only links while the desktop sidebar is collapsed. */
  protected collapsedTooltip(key: string): string | null {
    this.locale.lang();
    if (this.isMobile() || !this.sidebarCollapsed()) {
      return null;
    }
    return this.transloco.translate(key);
  }

  protected toggleTheme(): void {
    this.theme.setTheme(this.theme.theme() === 'dark' ? 'light' : 'dark');
  }

  protected nextLanguage(): SupportedLang {
    return this.locale.lang() === 'en' ? 'ar' : 'en';
  }

  protected nextLanguageLabel(): string {
    const next = this.nextLanguage();
    return this.locale.availableLangs.find((l) => l.code === next)?.label ?? next;
  }

  protected toggleLanguage(): void {
    this.locale.setLang(this.nextLanguage());
  }

  protected themeLabel(value: Theme): string {
    switch (value) {
      case 'dark':
        return 'shell.themeDark';
      case 'high-contrast':
        return 'shell.themeHighContrast';
      default:
        return 'shell.themeLight';
    }
  }

  protected toggleAccountMenu(): void {
    if (this.accountOpen()) {
      this.closeAccountMenu();
    } else {
      this.accountOpen.set(true);
    }
  }

  protected openAccountMenu(event: Event): void {
    event.preventDefault();
    this.accountOpen.set(true);
    setTimeout(() => this.menuItems()[0]?.focus());
  }

  protected closeAccountMenu(restoreFocus = false): void {
    if (!this.accountOpen()) {
      return;
    }
    this.accountOpen.set(false);
    this.settingsOpen.set(false);
    if (restoreFocus) {
      this.avatarButton()?.nativeElement.focus();
    }
  }

  protected logout(): void {
    this.closeAccountMenu();
    void this.auth.logout().then(() => this.router.navigate(['/login']));
  }

  private menuItems(): HTMLElement[] {
    const root = this.accountMenu()?.nativeElement;
    return root ? Array.from(root.querySelectorAll<HTMLElement>('#account-dropdown [role^="menuitem"]')) : [];
  }

  protected onMenuKeydown(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const items = this.menuItems();
    if (!items.length) {
      return;
    }
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    if (event.key === 'ArrowUp') next = current <= 0 ? items.length - 1 : current - 1;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    items[next]?.focus();
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    const root = this.accountMenu()?.nativeElement;
    if (this.accountOpen() && root && !root.contains(event.target as Node)) {
      this.closeAccountMenu();
    }
  }

  protected toggleSidebar(): void {
    if (this.isMobile()) {
      this.sidebarOpen.update((open) => !open);
      return;
    }
    this.setCollapsed(!this.sidebarCollapsed());
  }

  protected closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closeSidebar();
    this.closeAccountMenu(true);
  }

}
