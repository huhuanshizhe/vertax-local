/** Runs before e2e modules load — disable queue so tests don't need Redis. */
process.env.VERTAX_DISABLE_QUEUE = process.env.VERTAX_DISABLE_QUEUE || '1';
