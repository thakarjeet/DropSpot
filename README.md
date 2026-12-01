# DropSpot

DropSpot is a community water-issue reporting board for leaks and water-service interruptions. It supports **UN Sustainable Development Goal 6: Clean Water and Sanitation** by helping people share local concerns and follow community-submitted status updates.

The site is a static HTML/CSS/JavaScript app. Supabase provides the shared database, and GitHub Pages hosts the public site. No build step or package installation is required.

## Features

- Submit a report for a leak or water-service interruption, with live character counters.
- A privacy check warns when a draft looks like a phone number, email, or street address before posting.
- Search (press `/` to jump to search) and filter reports by type, status, saved items, followed areas, and reports marked “Affecting me”.
- Sort by newest, oldest, or needs-attention first, and page through the feed with “Show more”.
- Mark a report as “Me too” to show that it affects you, and track those reports in their own tab.
- In local preview mode, change a report’s status (Needs attention, Being checked, Resolved) from its dropdown.
- Export the currently visible reports as a CSV file. Cells are protected against spreadsheet formula injection.
- Motion and polish: animated stats, orbiting hero illustration, staggered report entrance, and a highlight when a shared link opens. All motion respects reduced-motion settings.
- Save useful reports in this browser, follow neighborhoods, and share direct links to individual reports.
- View a shared report board backed by Supabase; it refreshes automatically and can be refreshed manually.
- Use a local-only preview with fictional sample reports before connecting Supabase.
- See a clear notice when the shared database is not configured or available.

## Set up the shared report board

1. Create a Supabase project.
2. In the Supabase dashboard, open **SQL Editor**, paste in [`supabase/schema.sql`](./supabase/schema.sql), and run it. This creates the table, row-level security policies, and clearly labeled fictional sample reports.
3. In Supabase, open **Project Settings → API Keys** (or the project’s **Connect** dialog). Copy the **Project URL** and the **Publishable key**. Do not use a secret key or service-role key.
4. Open [`config.js`](./config.js) and fill in the two values:

   ```js
   window.DROPSPOT_CONFIG = {
     supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
     supabasePublishableKey: "sb_publishable_your_key",
   };
   ```

   A publishable key is intended for public browser code. The database’s row-level security policies—not secrecy of this key—protect the database. Never put a Supabase secret/service-role key in this project.

## Publish on GitHub Pages

1. Create a GitHub repository and upload the project files, keeping the `supabase` folder and its `schema.sql` file in place.
2. Make sure `config.js` contains the Supabase Project URL and Publishable key before publishing. These are public client settings; never put a secret/service-role key there.
3. In the repository, open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**, select the `main` branch and `/(root)` folder, then save.
5. Wait for the Pages deployment to finish. GitHub will show the public site URL in the Pages settings.

Opening `index.html` directly works as a local preview. To test shared reports, publish the site and use the GitHub Pages URL; local `file://` pages may not be allowed to make cross-origin Supabase requests.

## Files

- `index.html` — page structure and accessible report form
- `styles.css` — responsive visual design
- `app.js` — search, filters, local preview, and Supabase REST API integration
- `config.js` — public Supabase URL and Publishable key
- `favicon.svg` — DropSpot browser icon
- `supabase/schema.sql` — database table, access policies, and fictional sample data

## Important limitations

- Reports are public and unverified. The current prototype lets anyone read and submit reports; it does not include sign-in, moderation, or server-side rate limiting.
- Saved reports, followed areas, and “Affecting me” marks are browser-local preferences; they are not synced to other devices.
- Status changes from the dropdown are saved only in the local preview. On the shared Supabase board, anonymous users can only create new reports; statuses must be changed from the Supabase dashboard.
- The privacy check is a simple pattern match. It can miss personal details and may flag harmless text, so users must still review what they post.
- Do not submit personal information, exact home addresses, or sensitive details. DropSpot is not an emergency service; contact the local water provider for urgent issues.
- Before using this beyond a hackathon demo, add abuse controls such as rate limiting, moderation, and a way to flag/remove unsuitable reports.

## Hackathon submission text

**Project description:** DropSpot is a community reporting website for water leaks and service interruptions. Residents can submit a short report and browse updates from their area. The project supports UN SDG 6 by making local water concerns easier to share and follow. Reports are community-submitted and unverified; DropSpot is not an official utility or emergency service.

**Intended audience:** Residents and community groups who want to share and follow local water-service concerns.

**Technology stack:** HTML, CSS, vanilla JavaScript, Supabase PostgreSQL/REST API, GitHub Pages.

After publishing, add the GitHub Pages URL and repository URL to your submission, and capture at least three screenshots of the deployed app (dashboard, report form, and filtered/updated report feed). A short demo video is optional.
