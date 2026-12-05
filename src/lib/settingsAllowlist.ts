export const PUBLIC_SETTINGS_ALLOWLIST = ['site_name', 'theme_colors', 'feature_flags', 'primary_accent_color'] as const;

export const isPublicSetting = (key: string): key is typeof PUBLIC_SETTINGS_ALLOWLIST[number] =>
  (PUBLIC_SETTINGS_ALLOWLIST as readonly string[]).includes(key);

export const ADMIN_SAFE_SETTINGS = ['site_name', 'theme_colors', 'feature_flags', 'primary_accent_color', 'discord_webhook_url', 'steam_api_key', 'twitch_client_id', 'network_servers', 'site_description', 'x_account_url'] as const;

export const isAdminSetting = (key: string): key is typeof ADMIN_SAFE_SETTINGS[number] =>
  (ADMIN_SAFE_SETTINGS as readonly string[]).includes(key);

export type PublicSettingKey = typeof PUBLIC_SETTINGS_ALLOWLIST[number];
export type AdminSettingKey = typeof ADMIN_SAFE_SETTINGS[number];
