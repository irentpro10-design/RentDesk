// Public values only. Access is decided by the server (row level security) and by Google Sheets sharing.
// Never put a secret or service key here: anyone can read this file.
window.RD_CONFIG = Object.freeze({
  supabaseUrl: 'https://vlotgrvmwstfwgpgtkvp.supabase.co',
  supabaseKey: 'sb_publishable_l1nvIWZGWabe2VcUFBLy3w_cAJWvDmP',
  googleClientId: '510497478941-1gbhok0vb7hetg68pb3k89faea8uanj6.apps.googleusercontent.com',
  // Where the sign-in cookie is handled. GitHub Pages runs no functions, so there sign-in ends with the page;
  // every other address of this site (Cloudflare Pages or the shop's own domain) has it.
  sessionPath: location.hostname.endsWith('.github.io') ? '' : '/api/session',
  // The site's address after the move, e.g. 'https://name.example/'. When set, the old GitHub address forwards there.
  siteUrl: 'https://rentdesk-th.pages.dev/',
  photos: false,
  staff: false, // sign-up and the employee list: needs the staff database change
  shopAccount: false // password sign-in, Sheets read by the site: needs GOOGLE_SA_KEY and the staff_login function // device photos: turned on once the database permission test has passed
});
