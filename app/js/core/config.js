/**
 * Runtime configuration.
 *
 * Nothing secret lives here — only public identifiers. Anything that must stay
 * private (Bunny API key, Cloudinary signing secret, service role key) belongs
 * server-side in an Edge Function, never in a file the browser downloads.
 */

export const CONFIG = {
  /**
   * Where listings come from.
   *   'fixtures' — real MVP listings baked in, so the feed is testable before
   *                the new Supabase project exists.
   *   'supabase' — the live backend. Switch here once credentials land.
   */
  dataSource: 'supabase',

  supabase: {
    url: 'https://beiabzyzfazbvsnmwpaa.supabase.co',
    // Public by design. It is safe to publish ONLY because row-level security
    // decides what it can read and write — so every table ships with RLS in the
    // same change that creates it, never as a follow-up.
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJlaWFienl6ZmF6YnZzbm13cGFhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcwOTk2MzAsImV4cCI6MjEwMjY3NTYzMH0.zy9m2O0Dslo4Fb-KrJC6OixvlgsYO7oJqCUnC4Uhn0E',
  },

  /**
   * Bunny Stream. Both values are public — they appear in every video URL.
   * The API key that creates videos is NOT here; it lives in an Edge Function.
   */
  bunny: {
    libraryId: '731802',
    cdnHost: 'vz-f5ff1285-ab9.b-cdn.net',
  },

  /**
   * Video host. Cloudinary for now because the existing footage is already
   * there; Bunny is the destination. Only core/media.js reads this.
   */
  mediaProvider: 'cloudinary',

  feed: {
    pageSize: 8,      // rows fetched per page
    windowRadius: 2,  // cards kept armed either side of the active one
  },

  campus: {
    name: 'OAU',
    studentDomain: '@student.oauife.edu.ng',
  },
};
