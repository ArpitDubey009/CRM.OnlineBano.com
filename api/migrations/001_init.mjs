// 001_init.mjs — OnlineBanoCRM schema v1 (plan v2.0 §5)
// MySQL 8 / MariaDB 11 compatible. InnoDB, utf8mb4, UTC datetimes.

export async function up(knex) {
  await knex.schema.createTable('tenants', (t) => {
    t.bigIncrements('id').primary();
    t.specificType('ulid', 'CHAR(26)').notNullable().unique();
    t.string('name', 120).notNullable();
    t.enum('status', ['active', 'suspended']).notNullable().defaultTo('active');
    t.bigInteger('created_by').unsigned().nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('updated_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('deleted_at', 'DATETIME(3)').nullable();
  });

  await knex.schema.createTable('users', (t) => {
    t.bigIncrements('id').primary();
    t.specificType('ulid', 'CHAR(26)').notNullable().unique();
    t.bigInteger('tenant_id').unsigned().nullable().references('id').inTable('tenants');
    t.enum('role', ['superadmin', 'admin', 'employee']).notNullable();
    t.string('username', 60).notNullable().unique(); // login has no tenant selector → globally unique
    t.string('name', 120).notNullable();
    t.string('password_hash', 255).notNullable();
    t.enum('status', ['active', 'disabled']).notNullable().defaultTo('active');
    t.integer('session_version').notNullable().defaultTo(1);
    t.integer('failed_attempts').notNullable().defaultTo(0);
    t.specificType('locked_until', 'DATETIME(3)').nullable();
    t.enum('theme_pref', ['light', 'dark']).notNullable().defaultTo('light');
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('updated_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('deleted_at', 'DATETIME(3)').nullable();
    t.index(['tenant_id', 'role'], 'idx_users_tenant_role');
  });

  await knex.schema.createTable('refresh_tokens', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('user_id').unsigned().notNullable().references('id').inTable('users');
    t.specificType('family_id', 'CHAR(26)').notNullable();
    t.specificType('token_hash', 'CHAR(64)').notNullable().unique();
    t.specificType('expires_at', 'DATETIME(3)').notNullable();
    t.specificType('revoked_at', 'DATETIME(3)').nullable();
    t.bigInteger('replaced_by').unsigned().nullable();
    t.string('ip', 45).nullable();
    t.string('user_agent', 255).nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['user_id'], 'idx_rt_user');
    t.index(['family_id'], 'idx_rt_family');
  });

  await knex.schema.createTable('subscription_plans', (t) => {
    t.increments('id').primary();
    t.string('code', 10).notNullable().unique();
    t.string('label', 40).notNullable();
    t.integer('duration_days').nullable();
  });

  await knex.schema.createTable('subscriptions', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('tenant_id').unsigned().notNullable().unique().references('id').inTable('tenants');
    t.integer('plan_id').unsigned().notNullable().references('id').inTable('subscription_plans');
    t.specificType('starts_at', 'DATETIME(3)').notNullable();
    t.specificType('expires_at', 'DATETIME(3)').nullable(); // NULL = never expires
    t.enum('status', ['active', 'expired']).notNullable().defaultTo('active');
    t.bigInteger('extended_by').unsigned().nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('updated_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['expires_at'], 'idx_sub_expiry');
  });

  await knex.schema.createTable('leads', (t) => {
    t.bigIncrements('id').primary();
    t.specificType('ulid', 'CHAR(26)').notNullable().unique();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.enum('platform', ['website','facebook','instagram','whatsapp','linkedin','indiamart','workindia','email','google_sheet','call','manual','csv']).notNullable();
    t.string('name', 160).notNullable();
    t.string('phone_raw', 30).nullable();
    t.string('email_raw', 190).nullable();
    t.string('phone_norm', 20).nullable();
    t.string('email_norm', 190).nullable();
    t.text('message').nullable();
    t.enum('status', ['new','claimed','contacted','converted','not_converted']).notNullable().defaultTo('new');
    t.bigInteger('owner_id').unsigned().nullable().references('id').inTable('users');
    t.specificType('claimed_at', 'DATETIME(3)').nullable();
    t.string('provider', 30).nullable();
    t.string('external_id', 190).nullable();
    t.string('source_event_id', 190).nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('updated_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('deleted_at', 'DATETIME(3)').nullable();
    t.specificType('erased_at', 'DATETIME(3)').nullable();
    t.unique(['tenant_id', 'phone_norm'], 'uq_leads_tenant_phone');
    t.unique(['tenant_id', 'email_norm'], 'uq_leads_tenant_email');
    t.unique(['tenant_id', 'provider', 'external_id'], 'uq_leads_tenant_external');
    t.index(['tenant_id', 'platform', 'created_at'], 'idx_leads_tenant_platform');
    t.index(['tenant_id', 'status'], 'idx_leads_tenant_status');
    t.index(['tenant_id', 'owner_id'], 'idx_leads_tenant_owner');
    t.index(['tenant_id', 'created_at'], 'idx_leads_tenant_created');
  });

  await knex.schema.createTable('lead_remarks', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.bigInteger('lead_id').unsigned().notNullable().references('id').inTable('leads');
    t.bigInteger('author_id').unsigned().notNullable().references('id').inTable('users');
    t.text('body').notNullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['tenant_id', 'lead_id'], 'idx_remarks_lead');
  });

  await knex.schema.createTable('lead_activity', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.bigInteger('lead_id').unsigned().notNullable().references('id').inTable('leads');
    t.bigInteger('actor_id').unsigned().nullable().references('id').inTable('users');
    t.string('action', 60).notNullable();
    t.json('meta').nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['tenant_id', 'lead_id', 'created_at'], 'idx_activity_lead');
  });

  await knex.schema.createTable('lead_duplicate_hits', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.json('incoming_payload').nullable();
    t.bigInteger('matched_lead_id').unsigned().notNullable().references('id').inTable('leads');
    t.enum('match_type', ['phone', 'email', 'both', 'event']).notNullable();
    t.string('source', 30).notNullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['tenant_id', 'created_at'], 'idx_dup_tenant');
    t.index(['matched_lead_id'], 'idx_dup_lead');
  });

  await knex.schema.createTable('consent_records', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.string('kind', 40).notNullable();
    t.string('granted_by', 120).notNullable();
    t.string('text_version', 20).notNullable();
    t.string('ip', 45).nullable();
    t.string('user_agent', 255).nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('revoked_at', 'DATETIME(3)').nullable();
  });

  await knex.schema.createTable('integrations', (t) => {
    t.bigIncrements('id').primary();
    t.specificType('ulid', 'CHAR(26)').notNullable().unique();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.enum('provider', ['website','meta','whatsapp','indiamart','google_sheet','email']).notNullable();
    t.json('config').nullable();
    t.text('secrets_encrypted').nullable();
    t.integer('key_version').notNullable().defaultTo(1);
    t.enum('status', ['connected','disconnected','error']).notNullable().defaultTo('disconnected');
    t.bigInteger('consent_id').unsigned().nullable().references('id').inTable('consent_records');
    t.string('authorized_by', 120).nullable();
    t.specificType('last_sync_at', 'DATETIME(3)').nullable();
    t.text('last_error').nullable();
    t.json('cursor').nullable();
    t.specificType('connected_at', 'DATETIME(3)').nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('updated_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.unique(['tenant_id', 'provider'], 'uq_integration_tenant_provider');
  });

  await knex.schema.createTable('integration_events', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('tenant_id').unsigned().nullable();
    t.string('provider', 30).notNullable();
    t.string('event_id', 190).notNullable();
    t.json('payload').nullable();
    t.boolean('signature_ok').notNullable().defaultTo(false);
    t.specificType('received_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('processed_at', 'DATETIME(3)').nullable();
    t.enum('status', ['pending','processing','done','dead','duplicate']).notNullable().defaultTo('pending');
    t.integer('attempts').notNullable().defaultTo(0);
    t.text('last_error').nullable();
    t.unique(['provider', 'event_id'], 'uq_event_provider_id');
    t.index(['status', 'received_at'], 'idx_event_status');
  });

  await knex.schema.createTable('jobs', (t) => {
    t.bigIncrements('id').primary();
    t.string('type', 60).notNullable();
    t.bigInteger('tenant_id').unsigned().nullable();
    t.json('payload').nullable();
    t.specificType('run_at', 'DATETIME(3)').notNullable();
    t.enum('status', ['pending','running','done','dead']).notNullable().defaultTo('pending');
    t.integer('attempts').notNullable().defaultTo(0);
    t.specificType('locked_at', 'DATETIME(3)').nullable();
    t.string('locked_by', 60).nullable();
    t.text('last_error').nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.specificType('updated_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['status', 'run_at'], 'idx_jobs_claim');
  });

  await knex.schema.createTable('notifications', (t) => {
    t.bigIncrements('id').primary();
    t.specificType('ulid', 'CHAR(26)').notNullable().unique();
    t.bigInteger('tenant_id').unsigned().nullable();
    t.bigInteger('user_id').unsigned().nullable();
    t.string('kind', 40).notNullable();
    t.string('title', 200).notNullable();
    t.text('body').nullable();
    t.json('payload').nullable();
    t.specificType('read_at', 'DATETIME(3)').nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['tenant_id', 'user_id', 'created_at'], 'idx_notif_target');
  });

  await knex.schema.createTable('affiliates', (t) => {
    t.bigIncrements('id').primary();
    t.specificType('ulid', 'CHAR(26)').notNullable().unique();
    t.bigInteger('tenant_id').unsigned().notNullable().references('id').inTable('tenants');
    t.string('contact_name', 120).notNullable();
    t.string('email', 190).notNullable();
    t.string('phone', 30).notNullable();
    t.string('company', 160).nullable();
    t.text('notes').nullable();
    t.enum('status', ['pending','approved','rejected']).notNullable().defaultTo('pending');
    t.bigInteger('approved_by').unsigned().nullable();
    t.specificType('approved_at', 'DATETIME(3)').nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
  });

  await knex.schema.createTable('audit_logs', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('actor_id').unsigned().nullable();
    t.bigInteger('tenant_id').unsigned().nullable();
    t.string('action', 80).notNullable();
    t.string('entity', 40).notNullable();
    t.string('entity_id', 40).nullable();
    t.json('before').nullable();
    t.json('after').nullable();
    t.string('ip', 45).nullable();
    t.string('request_id', 40).nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['tenant_id', 'created_at'], 'idx_audit_tenant');
    t.index(['action'], 'idx_audit_action');
  });

  await knex.schema.createTable('login_attempts', (t) => {
    t.bigIncrements('id').primary();
    t.string('username', 60).notNullable();
    t.bigInteger('tenant_id').unsigned().nullable();
    t.string('ip', 45).nullable();
    t.boolean('success').notNullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
    t.index(['username', 'created_at'], 'idx_attempt_user');
    t.index(['ip', 'created_at'], 'idx_attempt_ip');
  });

  await knex.schema.createTable('password_resets', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('user_id').unsigned().notNullable().references('id').inTable('users');
    t.specificType('token_hash', 'CHAR(64)').notNullable().unique();
    t.specificType('expires_at', 'DATETIME(3)').notNullable();
    t.specificType('used_at', 'DATETIME(3)').nullable();
    t.specificType('created_at', 'DATETIME(3)').notNullable().defaultTo(knex.fn.now(3));
  });

  await knex.schema.createTable('presence', (t) => {
    t.bigInteger('user_id').unsigned().primary().references('id').inTable('users');
    t.bigInteger('tenant_id').unsigned().nullable();
    t.specificType('last_seen_at', 'DATETIME(3)').notNullable();
    t.string('client_info', 120).nullable();
  });

  await knex.schema.createTable('daily_lead_stats', (t) => {
    t.bigInteger('tenant_id').unsigned().notNullable();
    t.specificType('day', 'DATE').notNullable();
    t.string('platform', 20).notNullable();
    t.integer('total').notNullable().defaultTo(0);
    t.integer('converted').notNullable().defaultTo(0);
    t.primary(['tenant_id', 'day', 'platform']);
  });

  await knex.schema.createTable('settings', (t) => {
    t.bigInteger('tenant_id').unsigned().notNullable();
    t.string('key', 60).notNullable();
    t.string('value', 255).notNullable();
    t.primary(['tenant_id', 'key']);
  });

  await knex('subscription_plans').insert([
    { code: '1m', label: '1 Month', duration_days: 30 },
    { code: '6m', label: '6 Months', duration_days: 182 },
    { code: '1y', label: '1 Year', duration_days: 365 },
    { code: 'never', label: 'Never Expires', duration_days: null },
  ]);
}

export async function down(knex) {
  const tables = ['settings','daily_lead_stats','presence','password_resets','login_attempts','audit_logs','affiliates','notifications','jobs','integration_events','integrations','consent_records','lead_duplicate_hits','lead_activity','lead_remarks','leads','subscriptions','subscription_plans','refresh_tokens','users','tenants'];
  for (const t of tables) await knex.schema.dropTableIfExists(t);
}
