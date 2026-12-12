// Backend settings. The site reads the video list from Supabase;
// if that fails (or SUPABASE_URL is empty) it falls back to videos.json.
// The publishable key is meant to be public: it can only read rows the table allows.
window.MINDIVO_CONFIG={
  SUPABASE_URL:"https://rsbeopfmqkgncbotgfat.supabase.co",
  SUPABASE_KEY:"sb_publishable_t4cbVAaCSB1xPJtz5nZo8g_bjyioBJ_",
  TABLE:"mindivo_videos",
  REFRESH_SECONDS:20
};
