import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import {
  AccountInfo,
  AccountRole,
  AccountSettingsService,
} from '../../core/account/account-settings.service';
import { SupportedLang } from '../../core/i18n/locale.service';
import { Theme } from '../../core/theme/theme.service';

interface AccountDraft {
  userName: string;
  displayName: string;
  email: string;
  roleNames: string[];
  theme: Theme;
  language: SupportedLang;
  sidebarCollapsed: boolean;
  connectorView: 'list' | 'tree';
  newPassword: string;
}

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [FormsModule, TranslocoModule],
  template: `
    <div class="page-header">
      <h1 class="page-title">{{ 'settings.title' | transloco }}</h1>
      <p class="page-subtitle">{{ 'settings.subtitle' | transloco }}</p>
    </div>

    @if (loading()) {
      <p class="state-text">{{ 'common.loading' | transloco }}</p>
    } @else if (!account()) {
      <p class="message message--error" role="alert">{{ 'settings.loadFailed' | transloco }}</p>
    } @else {
      <div class="settings-grid">
        <section class="card" aria-labelledby="profile-heading">
          <h2 id="profile-heading">{{ 'settings.profile.title' | transloco }}</h2>
          <p class="card-note">{{ 'settings.profile.note' | transloco }}</p>

          <form class="form" (ngSubmit)="saveProfile()">
            <label class="field">
              <span>{{ 'settings.profile.username' | transloco }}</span>
              <input class="form-input" name="userName" [(ngModel)]="profile.userName" autocomplete="username" required />
            </label>
            <label class="field">
              <span>{{ 'settings.profile.displayName' | transloco }}</span>
              <input class="form-input" name="displayName" [(ngModel)]="profile.displayName" autocomplete="name" />
            </label>
            <label class="field">
              <span>{{ 'settings.profile.email' | transloco }}</span>
              <input class="form-input" name="email" type="email" [(ngModel)]="profile.email" autocomplete="email" />
            </label>
            <div class="field">
              <span>{{ 'settings.profile.roles' | transloco }}</span>
              <div class="chips">
                @for (role of account()!.roles; track role) {
                  <span class="chip">{{ role }}</span>
                } @empty {
                  <span class="muted">{{ 'settings.profile.noRoles' | transloco }}</span>
                }
              </div>
            </div>

            @if (profileMessage()) {
              <p class="message" [class.message--error]="profileError()" [class.message--success]="!profileError()" role="status">
                {{ profileMessage() }}
              </p>
            }

            <div class="actions">
              <button type="submit" class="btn-primary" [disabled]="savingProfile()">
                {{ 'settings.save' | transloco }}
              </button>
            </div>
          </form>
        </section>

        <section class="card" aria-labelledby="password-heading">
          <h2 id="password-heading">{{ 'settings.password.title' | transloco }}</h2>
          <p class="card-note">{{ 'settings.password.note' | transloco }}</p>

          <form class="form" (ngSubmit)="changePassword()">
            <label class="field">
              <span>{{ 'settings.password.current' | transloco }}</span>
              <input class="form-input" name="currentPassword" type="password" [(ngModel)]="password.current" autocomplete="current-password" />
            </label>
            <label class="field">
              <span>{{ 'settings.password.new' | transloco }}</span>
              <input class="form-input" name="newPassword" type="password" [(ngModel)]="password.next" autocomplete="new-password" />
            </label>
            <label class="field">
              <span>{{ 'settings.password.confirm' | transloco }}</span>
              <input class="form-input" name="confirmPassword" type="password" [(ngModel)]="password.confirm" autocomplete="new-password" />
            </label>

            @if (passwordMessage()) {
              <p class="message" [class.message--error]="passwordError()" [class.message--success]="!passwordError()" role="status">
                {{ passwordMessage() }}
              </p>
            }

            <div class="actions">
              <button type="submit" class="btn-primary" [disabled]="savingPassword()">
                {{ 'settings.password.change' | transloco }}
              </button>
            </div>
          </form>
        </section>

        <section class="card" aria-labelledby="preferences-heading">
          <h2 id="preferences-heading">{{ 'settings.preferences.title' | transloco }}</h2>
          <p class="card-note">{{ 'settings.preferences.note' | transloco }}</p>

          <form class="form" (ngSubmit)="savePreferences()">
            <label class="field">
              <span>{{ 'settings.preferences.theme' | transloco }}</span>
              <select class="form-input" name="theme" [(ngModel)]="preferences.theme">
                <option value="light">{{ 'shell.themeLight' | transloco }}</option>
                <option value="dark">{{ 'shell.themeDark' | transloco }}</option>
                <option value="high-contrast">{{ 'shell.themeHighContrast' | transloco }}</option>
              </select>
            </label>
            <label class="field">
              <span>{{ 'settings.preferences.language' | transloco }}</span>
              <select class="form-input" name="language" [(ngModel)]="preferences.language">
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </label>
            <label class="field">
              <span>{{ 'settings.preferences.connectorView' | transloco }}</span>
              <select class="form-input" name="connectorView" [(ngModel)]="preferences.connectorView">
                <option value="list">{{ 'i2p.connectors.center.tree.listView' | transloco }}</option>
                <option value="tree">{{ 'i2p.connectors.center.tree.treeView' | transloco }}</option>
              </select>
            </label>
            <label class="check">
              <input type="checkbox" name="sidebarCollapsed" [(ngModel)]="preferences.sidebarCollapsed" />
              <span>{{ 'settings.preferences.sidebarCollapsed' | transloco }}</span>
            </label>

            @if (preferencesMessage()) {
              <p class="message" [class.message--error]="preferencesError()" [class.message--success]="!preferencesError()" role="status">
                {{ preferencesMessage() }}
              </p>
            }

            <div class="actions">
              <button type="submit" class="btn-primary" [disabled]="savingPreferences()">
                {{ 'settings.preferences.save' | transloco }}
              </button>
            </div>
          </form>
        </section>
      </div>

      @if (settings.isAdministrator()) {
        <section class="card accounts" aria-labelledby="accounts-heading">
          <h2 id="accounts-heading">{{ 'settings.accounts.title' | transloco }}</h2>
          <p class="card-note">{{ 'settings.accounts.note' | transloco }}</p>

          @if (accountsMessage()) {
            <p class="message" [class.message--error]="accountsError()" [class.message--success]="!accountsError()" role="status">
              {{ accountsMessage() }}
            </p>
          }

          <div class="account-list">
            @for (item of accounts(); track item.id) {
              <article class="account-card" [class.account-card--disabled]="item.isDisabled">
                <header class="account-card__head">
                  <div>
                    <strong>{{ item.userName }}</strong>
                    <span class="muted">{{ item.displayName || item.userName }}</span>
                  </div>
                  <span class="status" [class.status--off]="item.isDisabled">
                    {{ (item.isDisabled ? 'settings.accounts.disabled' : 'settings.accounts.active') | transloco }}
                  </span>
                </header>

                @if (drafts[item.id]; as draft) {
                  <div class="form form--account">
                    <label class="field">
                      <span>{{ 'settings.profile.username' | transloco }}</span>
                      <input class="form-input" [name]="'user-' + item.id" [(ngModel)]="draft.userName" />
                    </label>
                    <label class="field">
                      <span>{{ 'settings.profile.displayName' | transloco }}</span>
                      <input class="form-input" [name]="'display-' + item.id" [(ngModel)]="draft.displayName" />
                    </label>
                    <label class="field">
                      <span>{{ 'settings.profile.email' | transloco }}</span>
                      <input class="form-input" type="email" [name]="'email-' + item.id" [(ngModel)]="draft.email" />
                    </label>

                    <fieldset class="roles">
                      <legend>{{ 'settings.profile.roles' | transloco }}</legend>
                      @for (role of roles(); track role.id) {
                        <label class="check">
                          <input
                            type="checkbox"
                            [checked]="draft.roleNames.includes(role.name)"
                            (change)="toggleRole(draft, role.name, $event)"
                          />
                          <span>{{ role.name }}</span>
                        </label>
                      }
                    </fieldset>

                    <label class="field">
                      <span>{{ 'settings.preferences.theme' | transloco }}</span>
                      <select class="form-input" [name]="'theme-' + item.id" [(ngModel)]="draft.theme">
                        <option value="light">{{ 'shell.themeLight' | transloco }}</option>
                        <option value="dark">{{ 'shell.themeDark' | transloco }}</option>
                        <option value="high-contrast">{{ 'shell.themeHighContrast' | transloco }}</option>
                      </select>
                    </label>
                    <label class="field">
                      <span>{{ 'settings.preferences.language' | transloco }}</span>
                      <select class="form-input" [name]="'lang-' + item.id" [(ngModel)]="draft.language">
                        <option value="en">English</option>
                        <option value="ar">العربية</option>
                      </select>
                    </label>
                    <label class="field">
                      <span>{{ 'settings.preferences.connectorView' | transloco }}</span>
                      <select class="form-input" [name]="'view-' + item.id" [(ngModel)]="draft.connectorView">
                        <option value="list">{{ 'i2p.connectors.center.tree.listView' | transloco }}</option>
                        <option value="tree">{{ 'i2p.connectors.center.tree.treeView' | transloco }}</option>
                      </select>
                    </label>
                    <label class="check">
                      <input type="checkbox" [name]="'sidebar-' + item.id" [(ngModel)]="draft.sidebarCollapsed" />
                      <span>{{ 'settings.preferences.sidebarCollapsed' | transloco }}</span>
                    </label>
                    <label class="field">
                      <span>{{ 'settings.accounts.newPassword' | transloco }}</span>
                      <input class="form-input" type="password" [name]="'password-' + item.id" [(ngModel)]="draft.newPassword" autocomplete="new-password" />
                    </label>

                    <div class="actions">
                      <button type="button" class="btn-primary" [disabled]="busyAccount() === item.id" (click)="saveAccount(item, draft)">
                        {{ 'settings.accounts.save' | transloco }}
                      </button>
                      <button type="button" class="btn-secondary" [disabled]="busyAccount() === item.id || !draft.newPassword" (click)="resetPassword(item, draft)">
                        {{ 'settings.accounts.resetPassword' | transloco }}
                      </button>
                      @if (!item.isSystem && item.id !== account()?.id) {
                        <button type="button" class="btn-secondary" [disabled]="busyAccount() === item.id" (click)="toggleStatus(item)">
                          {{ (item.isDisabled ? 'settings.accounts.enable' : 'settings.accounts.disable') | transloco }}
                        </button>
                      }
                    </div>
                  </div>
                }
              </article>
            }
          </div>
        </section>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .page-header { margin-bottom: 1.5rem; }
    .page-title { margin: 0 0 0.25rem; font-size: 1.5rem; font-weight: 700; color: var(--heading-color, var(--text-color)); }
    .page-subtitle, .card-note, .muted, .state-text { color: var(--text-color-secondary); }
    .page-subtitle { margin: 0; }
    .settings-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
      gap: 1.25rem;
      align-items: start;
    }
    .card {
      padding: 1.25rem;
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-radius: 10px;
    }
    .card h2 { margin: 0 0 0.35rem; font-size: 1.125rem; }
    .card-note { margin: 0 0 1rem; font-size: 0.875rem; }
    .form { display: flex; flex-direction: column; gap: 0.9rem; }
    .form--account {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
      gap: 0.9rem;
      margin-top: 1rem;
    }
    .field { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.875rem; font-weight: 600; }
    .form-input {
      width: 100%;
      min-height: 2.4rem;
      padding: 0.45rem 0.65rem;
      border: 1px solid var(--surface-border);
      border-radius: 6px;
      background: var(--surface-card);
      color: var(--text-color);
      font: inherit;
      font-weight: 400;
      box-sizing: border-box;
    }
    .form-input:focus-visible, .check input:focus-visible, button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .check { display: inline-flex; align-items: center; gap: 0.5rem; font-size: 0.875rem; }
    .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .chip {
      padding: 0.15rem 0.6rem;
      border-radius: 999px;
      background: color-mix(in srgb, var(--primary-color) 12%, transparent);
      color: var(--primary-color);
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; grid-column: 1 / -1; }
    .btn-primary, .btn-secondary {
      min-height: 2.35rem;
      padding: 0.45rem 0.9rem;
      border-radius: 6px;
      border: 1px solid transparent;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary { background: var(--primary-color); color: var(--primary-color-text, #fff); }
    .btn-secondary { background: var(--surface-card); border-color: var(--surface-border); color: var(--text-color); }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .message { margin: 0; padding: 0.6rem 0.75rem; border-radius: 6px; font-size: 0.875rem; }
    .message--success { background: var(--color-success-surface, color-mix(in srgb, var(--color-success) 14%, transparent)); color: var(--color-success); }
    .message--error { background: var(--color-danger-surface, color-mix(in srgb, var(--color-danger) 14%, transparent)); color: var(--color-danger); }
    .accounts { margin-top: 1.25rem; }
    .account-list { display: flex; flex-direction: column; gap: 1rem; }
    .account-card {
      padding: 1rem;
      border: 1px solid var(--surface-border);
      border-radius: 8px;
    }
    .account-card--disabled { opacity: 0.75; }
    .account-card__head { display: flex; justify-content: space-between; gap: 1rem; align-items: center; }
    .account-card__head div { display: flex; flex-direction: column; }
    .status {
      padding: 0.15rem 0.6rem;
      border-radius: 999px;
      background: var(--color-success-surface, color-mix(in srgb, var(--color-success) 14%, transparent));
      color: var(--color-success);
      font-size: 0.75rem;
      font-weight: 600;
    }
    .status--off { background: var(--surface-hover); color: var(--text-color-secondary); }
    .roles {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem 1rem;
      grid-column: 1 / -1;
      margin: 0;
      padding: 0.75rem;
      border: 1px solid var(--surface-border);
      border-radius: 6px;
    }
    .roles legend { padding: 0 0.35rem; font-size: 0.875rem; font-weight: 600; }
  `],
})
export class SettingsPageComponent implements OnInit {
  protected readonly settings = inject(AccountSettingsService);
  private readonly transloco = inject(TranslocoService);

  protected readonly account = this.settings.account;
  protected readonly loading = signal(true);
  protected readonly accounts = signal<AccountInfo[]>([]);
  protected readonly roles = signal<AccountRole[]>([]);
  protected drafts: Record<string, AccountDraft> = {};

  protected profile = { userName: '', displayName: '', email: '' };
  protected password = { current: '', next: '', confirm: '' };
  protected preferences: {
    theme: Theme;
    language: SupportedLang;
    sidebarCollapsed: boolean;
    connectorView: 'list' | 'tree';
  } = { theme: 'light', language: 'en', sidebarCollapsed: false, connectorView: 'list' };

  protected readonly savingProfile = signal(false);
  protected readonly savingPassword = signal(false);
  protected readonly savingPreferences = signal(false);
  protected readonly busyAccount = signal<string | null>(null);

  protected readonly profileMessage = signal('');
  protected readonly profileError = signal(false);
  protected readonly passwordMessage = signal('');
  protected readonly passwordError = signal(false);
  protected readonly preferencesMessage = signal('');
  protected readonly preferencesError = signal(false);
  protected readonly accountsMessage = signal('');
  protected readonly accountsError = signal(false);

  async ngOnInit(): Promise<void> {
    const account = this.account() ?? (await this.settings.load());
    if (account) {
      this.fillOwnForms(account);
    }
    this.loading.set(false);

    if (this.settings.isAdministrator()) {
      await this.loadAccounts();
    }
  }

  protected async saveProfile(): Promise<void> {
    this.savingProfile.set(true);
    this.profileMessage.set('');
    try {
      const updated = await this.settings.updateProfile({ ...this.profile });
      this.fillOwnForms(updated);
      this.profileError.set(false);
      this.profileMessage.set(this.transloco.translate('settings.profile.saved'));
      if (this.settings.isAdministrator()) {
        await this.loadAccounts();
      }
    } catch (error) {
      this.profileError.set(true);
      this.profileMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.profile.failed')));
    } finally {
      this.savingProfile.set(false);
    }
  }

  protected async changePassword(): Promise<void> {
    this.passwordMessage.set('');
    if (this.password.next !== this.password.confirm) {
      this.passwordError.set(true);
      this.passwordMessage.set(this.transloco.translate('settings.password.mismatch'));
      return;
    }
    if (this.password.next.length < 8) {
      this.passwordError.set(true);
      this.passwordMessage.set(this.transloco.translate('settings.password.tooShort'));
      return;
    }

    this.savingPassword.set(true);
    try {
      await this.settings.changePassword(this.password.current, this.password.next);
      this.password = { current: '', next: '', confirm: '' };
      this.passwordError.set(false);
      this.passwordMessage.set(this.transloco.translate('settings.password.changed'));
    } catch (error) {
      this.passwordError.set(true);
      this.passwordMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.password.failed')));
    } finally {
      this.savingPassword.set(false);
    }
  }

  protected async savePreferences(): Promise<void> {
    this.savingPreferences.set(true);
    this.preferencesMessage.set('');
    try {
      const updated = await this.settings.updatePreferences({ ...this.preferences });
      this.fillPreferences(updated);
      this.preferencesError.set(false);
      this.preferencesMessage.set(this.transloco.translate('settings.preferences.saved'));
    } catch (error) {
      this.preferencesError.set(true);
      this.preferencesMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.preferences.failed')));
    } finally {
      this.savingPreferences.set(false);
    }
  }

  protected toggleRole(draft: AccountDraft, role: string, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    draft.roleNames = checked
      ? [...new Set([...draft.roleNames, role])]
      : draft.roleNames.filter((name) => name !== role);
  }

  protected async saveAccount(item: AccountInfo, draft: AccountDraft): Promise<void> {
    this.busyAccount.set(item.id);
    this.accountsMessage.set('');
    try {
      await this.settings.updateAccount(item.id, {
        userName: draft.userName,
        displayName: draft.displayName,
        email: draft.email,
        roleNames: draft.roleNames,
        theme: draft.theme,
        language: draft.language,
        sidebarCollapsed: draft.sidebarCollapsed,
        connectorView: draft.connectorView,
      });
      this.accountsError.set(false);
      this.accountsMessage.set(this.transloco.translate('settings.accounts.saved', { name: draft.userName }));
      const own = this.account();
      if (own) {
        this.fillOwnForms(own);
      }
      await this.loadAccounts();
    } catch (error) {
      this.accountsError.set(true);
      this.accountsMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.accounts.failed')));
    } finally {
      this.busyAccount.set(null);
    }
  }

  protected async resetPassword(item: AccountInfo, draft: AccountDraft): Promise<void> {
    this.busyAccount.set(item.id);
    this.accountsMessage.set('');
    try {
      await this.settings.resetAccountPassword(item.id, draft.newPassword);
      draft.newPassword = '';
      this.accountsError.set(false);
      this.accountsMessage.set(this.transloco.translate('settings.accounts.passwordReset', { name: item.userName }));
    } catch (error) {
      this.accountsError.set(true);
      this.accountsMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.accounts.passwordFailed')));
    } finally {
      this.busyAccount.set(null);
    }
  }

  protected async toggleStatus(item: AccountInfo): Promise<void> {
    this.busyAccount.set(item.id);
    this.accountsMessage.set('');
    try {
      await this.settings.setAccountStatus(item.id, !item.isDisabled);
      this.accountsError.set(false);
      this.accountsMessage.set(this.transloco.translate(item.isDisabled ? 'settings.accounts.enabled' : 'settings.accounts.disabledMessage', { name: item.userName }));
      await this.loadAccounts();
    } catch (error) {
      this.accountsError.set(true);
      this.accountsMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.accounts.statusFailed')));
    } finally {
      this.busyAccount.set(null);
    }
  }

  private async loadAccounts(): Promise<void> {
    try {
      const [accounts, roles] = await Promise.all([
        this.settings.listAccounts(),
        this.settings.listRoles(),
      ]);
      this.accounts.set(accounts);
      this.roles.set(roles);
      const drafts: Record<string, AccountDraft> = {};
      for (const item of accounts) {
        drafts[item.id] = {
          userName: item.userName,
          displayName: item.displayName ?? '',
          email: item.email ?? '',
          roleNames: [...item.roles],
          theme: item.theme ?? this.currentTheme(),
          language: item.language ?? (document.documentElement.lang === 'ar' ? 'ar' : 'en'),
          sidebarCollapsed: item.sidebarCollapsed,
          connectorView: item.connectorView ?? 'list',
          newPassword: '',
        };
      }
      this.drafts = drafts;
    } catch (error) {
      this.accountsError.set(true);
      this.accountsMessage.set(this.settings.errorMessage(error, this.transloco.translate('settings.accounts.loadFailed')));
    }
  }

  private fillOwnForms(account: AccountInfo): void {
    this.profile = {
      userName: account.userName,
      displayName: account.displayName ?? '',
      email: account.email ?? '',
    };
    this.fillPreferences(account);
  }

  private currentTheme(): Theme {
    const documentTheme = document.documentElement.getAttribute('data-theme');
    return documentTheme === 'dark' || documentTheme === 'high-contrast' ? documentTheme : 'light';
  }

  private fillPreferences(account: AccountInfo): void {
    const theme: Theme = account.theme ?? this.currentTheme();
    const language: SupportedLang =
      account.language ?? (document.documentElement.lang === 'ar' ? 'ar' : 'en');
    this.preferences = {
      theme,
      language,
      sidebarCollapsed: account.sidebarCollapsed,
      connectorView: account.connectorView ?? 'list',
    };
  }
}
