Context for Claude:
We just completed a major UI overhaul for the FindOffCampus services dashboard using vanilla JavaScript, DOM manipulation, and modular CSS. Do not attempt to convert this to React. The UI is ready, but the data is currently mocked. Your task is to wire these static UI components to our Supabase backend.

1. 🗄️ Supabase Database Schema Updates
We need new tables and columns to support the economy and Print Hub. Please provide the SQL to create/update these:

Update Profiles: Add coins (integer, default 0), streak (integer, default 0), referral_code (unique string), and referred_by (foreign key).

Create print_jobs: Columns for id, user_id, file_url (mapped to Supabase Storage), token (4-digit string), and status (pending/printed).

Create withdrawals: Columns for user_id, amount_in_coins, naira_value, and status.

Create challenges: Columns for id, title, description, access_code, is_active, and date.

2. 🗺️ Routing & View Setup
We added several new buttons in home.js that trigger router pushes. You need to create the skeleton views for these and register them in app.js.

Create views/printhub.js: A view with a file input, an upload button, and a display area for the 4-digit token.

Create views/refer.js: A view displaying the user's unique referral code, a "Copy" button, and a list of users they have successfully referred.

Create views/wallet.js: A view showing the current coin balance and a "Request Withdrawal" button (which should be disabled if coins < 1000).

Create views/guide.js: A static FAQ view replacing the old text wall, explaining Streaks, Coins, Print Hub, and disclaimers.

3. ⚙️ Core Logic & State Wiring
The state object passed to homeView is currently hardcoded. We need to fetch real data.

Write a function in data/source.js (or similar) to fetch the current user's profile data (coins, streak) and pass it into the router state.

Write a query to fetch active = true rows from the challenges table and map them to the challenges array in home.js, replacing the dummy data.

4. 🖨️ Specific Feature Implementation
Print Hub Upload: Write the Supabase Storage upload logic. Once uploaded, generate a random 4-digit string, save the record to the print_jobs table, and return the token to the UI.

CBT Challenge Entry: When a user clicks "Enter challenge code", prompt them for the access_code. Verify it against the Supabase challenges table before letting them into the quiz engine.