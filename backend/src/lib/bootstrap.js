/**
 * Makes sure the installation's administrator exists.
 *
 * The account named by ADMIN_EMAIL is created on first start (with
 * ADMIN_PASSWORD) and is kept an active administrator on every start,
 * which also makes it the way back in if every admin gets locked out.
 * ADMIN_PASSWORD is only used when the account is first created.
 */
async function ensureAdmin({ config, users }) {
  if (!config.adminEmail) {
    const hasAdmin = (await users.list()).some((user) => user.role === 'admin');
    return hasAdmin ? 'present' : 'missing';
  }

  return users.mutate(async (all) => {
    const existing = all.find((user) => user.email === config.adminEmail);

    if (existing) {
      if (existing.role === 'admin' && existing.active) return 'present';
      existing.role = 'admin';
      existing.active = true;
      existing.pendingApproval = false;
      existing.updatedAt = new Date().toISOString();
      return 'promoted';
    }

    if (config.adminPassword.length < 8) {
      throw new Error(
        'ADMIN_PASSWORD must be at least 8 characters to create the administrator account.'
      );
    }

    const admin = await users.build({
      email: config.adminEmail,
      name: config.adminName || 'Administrator',
      password: config.adminPassword,
      role: 'admin',
      extra: { lastLoginAt: null },
    });

    // A brand-new install with a pre-accounts workspace hands it to the admin.
    if (all.length === 0) await users.adoptLegacyWorkspace(admin.id);

    all.push(admin);
    return 'created';
  });
}

module.exports = { ensureAdmin };
