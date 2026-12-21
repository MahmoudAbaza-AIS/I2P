import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { RUNTIME_CONFIG } from '../config/runtime-config.loader';
import { LocaleService, SupportedLang } from '../i18n/locale.service';
import { Theme, ThemeService } from '../theme/theme.service';

export interface AccountInfo {
  id: string;
  userName: string;
  displayName: string | null;
  email: string | null;
  tenantId: string;
  isDisabled: boolean;
  isSystem: boolean;
  roles: string[];
  theme: Theme | null;
  language: SupportedLang | null;
  sidebarCollapsed: boolean;
  connectorView: 'list' | 'tree' | null;
  createdAtUtc: string;
  updatedAtUtc: string | null;
}

export interface AccountRole {
  id: string;
  name: string;
  description: string | null;
}

export interface ProfileUpdate {
  userName: string;
  displayName: string;
  email: string;
}

export interface PreferencesUpdate {
  theme: Theme;
  language: SupportedLang;
  sidebarCollapsed: boolean;
  connectorView: 'list' | 'tree';
}

export interface AdminAccountUpdate extends ProfileUpdate, PreferencesUpdate {
  roleNames: string[];
}

@Injectable({ providedIn: 'root' })
export class AccountSettingsService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly locale = inject(LocaleService);

  private readonly base = `${this.config.apiBaseUrl}/platform/account`;

  readonly account = signal<AccountInfo | null>(null);
  readonly loading = signal(false);
  readonly sidebarCollapsed = signal<boolean | null>(null);

  readonly isAdministrator = computed(() =>
    this.auth.hasRole('Administrator', 'Integration.Admin')
  );

  readonly connectorView = computed(() => this.account()?.connectorView ?? null);

  private loadedFor: string | null = null;

  constructor() {
    effect(() => {
      const authenticated = this.auth.isAuthenticated();
      const token = authenticated ? this.auth.getAccessToken() : null;
      untracked(() => {
        if (!authenticated) {
          this.account.set(null);
          this.sidebarCollapsed.set(null);
          this.loadedFor = null;
          return;
        }
        const key = token ?? 'session';
        if (this.loadedFor !== key) {
          this.loadedFor = key;
          void this.load();
        }
      });
    });

    effect(() => {
      const theme = this.theme.theme();
      const language = this.locale.lang();
      untracked(() => {
        const account = this.account();
        if (!account || this.loading()) {
          return;
        }
        const update: Partial<PreferencesUpdate> = {};
        if (account.theme !== theme) {
          update.theme = theme;
        }
        if (account.language !== language) {
          update.language = language;
        }
        if (Object.keys(update).length === 0) {
          return;
        }
        void firstValueFrom(
          this.http.put<AccountInfo>(`${this.base}/preferences`, update)
        )
          .then((updated) => this.account.set(updated))
          .catch(() => undefined);
      });
    });
  }

  async load(): Promise<AccountInfo | null> {
    this.loading.set(true);
    try {
      const account = await firstValueFrom(this.http.get<AccountInfo>(this.base));
      this.account.set(account);
      this.applyPreferences(account);
      return account;
    } catch {
      return null;
    } finally {
      this.loading.set(false);
    }
  }

  async updateProfile(update: ProfileUpdate): Promise<AccountInfo> {
    const account = await firstValueFrom(this.http.put<AccountInfo>(`${this.base}/profile`, update));
    this.account.set(account);
    if (account.userName) {
      sessionStorage.setItem('auth.platformUser', account.userName);
    }
    return account;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await firstValueFrom(
      this.http.put(`${this.base}/password`, { currentPassword, newPassword })
    );
  }

  async updatePreferences(update: PreferencesUpdate): Promise<AccountInfo> {
    const account = await firstValueFrom(
      this.http.put<AccountInfo>(`${this.base}/preferences`, update)
    );
    this.account.set(account);
    this.applyPreferences(account);
    return account;
  }

  saveSidebarCollapsed(collapsed: boolean): void {
    const account = this.account();
    if (!account || account.sidebarCollapsed === collapsed) {
      this.sidebarCollapsed.set(collapsed);
      return;
    }
    this.sidebarCollapsed.set(collapsed);
    void firstValueFrom(
      this.http.put<AccountInfo>(`${this.base}/preferences`, { sidebarCollapsed: collapsed })
    )
      .then((updated) => this.account.set(updated))
      .catch(() => undefined);
  }

  listAccounts(): Promise<AccountInfo[]> {
    return firstValueFrom(this.http.get<AccountInfo[]>(`${this.base}/users`));
  }

  listRoles(): Promise<AccountRole[]> {
    return firstValueFrom(this.http.get<AccountRole[]>(`${this.base}/users/roles`));
  }

  async updateAccount(id: string, update: AdminAccountUpdate): Promise<AccountInfo> {
    const updated = await firstValueFrom(
      this.http.put<AccountInfo>(`${this.base}/users/${id}`, update)
    );
    if (updated.id === this.account()?.id) {
      this.account.set(updated);
      this.applyPreferences(updated);
      sessionStorage.setItem('auth.platformUser', updated.userName);
    }
    return updated;
  }

  resetAccountPassword(id: string, newPassword: string): Promise<void> {
    return firstValueFrom(
      this.http.put<void>(`${this.base}/users/${id}/password`, { newPassword })
    );
  }

  setAccountStatus(id: string, isDisabled: boolean): Promise<AccountInfo> {
    return firstValueFrom(
      this.http.put<AccountInfo>(`${this.base}/users/${id}/status`, { isDisabled })
    );
  }

  errorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { detail?: string; title?: string; error?: string } | null;
      return body?.detail ?? body?.error ?? body?.title ?? fallback;
    }
    return fallback;
  }

  private applyPreferences(account: AccountInfo): void {
    if (account.theme) {
      this.theme.setTheme(account.theme);
    }
    if (account.language) {
      this.locale.setLang(account.language);
    }
    this.sidebarCollapsed.set(account.sidebarCollapsed);
  }
}
