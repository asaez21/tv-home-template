# Connecting a Tesla to Ale TV

Ale TV shows your Tesla's battery, range, charging, locks, doors, tires, cabin temperature and
where it is, plus Powerwall and solar if you have them. It only reads: it never unlocks, never
starts anything, and never wakes a sleeping car (a sleeping car shows its last known values).

Tesla only lets *registered* apps read car data, through its official Fleet API. So you make your
own small Tesla developer app once (about 20 minutes). Nothing here costs money for normal use:
Tesla gives every developer app a free monthly credit, and Ale TV paces itself to stay inside it.

Adapted from the Tesla setup kit in Mantel by Felix Jimenez (Apache 2.0). See NOTICE.

## What you need

- Your Tesla account.
- A free GitHub account (to host two small files on GitHub Pages).
- A computer with a terminal (Mac or Linux has `openssl` built in).

## 1. Make a key pair

Tesla checks that you own a web address by looking for a public key there. In a terminal:

```sh
mkdir tesla-site && cd tesla-site
openssl ecparam -name prime256v1 -genkey -noout -out private-key.pem
mkdir -p .well-known/appspecific
openssl ec -in private-key.pem -pubout -out .well-known/appspecific/com.tesla.3p.public-key.pem
touch .nojekyll
```

Keep `private-key.pem` on your computer and **don't upload or share it**. Ale TV doesn't need it
(it only reads, and reading doesn't need signed commands). Move it out of the folder before step 2.

## 2. Host your own callback page and public key (GitHub Pages)

1. On GitHub, create a new **public** repository named exactly `<your-username>.github.io`.
2. In the `tesla-site` folder, add a file `callback.html`. After you sign in to Tesla, Tesla sends
   you to this page with a `code` in the address; the page just shows that code so you can copy it.
   Something this small is enough:

   ```html
   <!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
   <title>Tesla code</title>
   <p>Copy this code into the Ale TV phone page:</p>
   <pre id="c" style="white-space:pre-wrap;word-break:break-all"></pre>
   <script>
     var q = new URLSearchParams(location.search);
     document.getElementById('c').textContent = q.get('code') || ('No code. ' + (q.get('error_description') || q.get('error') || ''));
   </script>
   ```

3. Upload everything in `tesla-site` (including the hidden `.well-known` folder and `.nojekyll`)
   to that repository, for example with GitHub Desktop or `git push`.
4. After a minute, check that this opens and shows a key:
   `https://<your-username>.github.io/.well-known/appspecific/com.tesla.3p.public-key.pem`

Your **domain** is `<your-username>.github.io`.

## 3. Create the Tesla developer app

1. Go to https://developer.tesla.com, sign in with your Tesla account, and choose **Create Application**.
2. Fill in:
   - **Allowed Origin:** `https://<your-username>.github.io`
   - **Allowed Redirect URI:** `https://<your-username>.github.io/callback.html`
   - **Scopes:** Vehicle Information, Vehicle Location (for At home / Away / Driving), and
     Energy Product Information (for Powerwall and solar).
3. Tesla may ask for billing details. The Fleet API is pay-per-use with a monthly free credit;
   Ale TV checks every 10 to 60 minutes (every 5 while a car charges or drives) and stops for the
   month before the credit runs out.
4. Copy the **Client ID** and **Client Secret**.

## 4. Connect on the TV

1. On the TV, open Settings › Widgets, pick the car widget, choose **Connect** and scan the code
   with your phone.
2. Pick **Tesla** and enter the Client ID, Client secret and your domain. Ale TV registers your
   domain with Tesla (Tesla checks the public key from step 2).
3. The page then shows a sign-in link. Open it on the phone, sign in to Tesla and allow access.
   Your callback page shows a code: copy it (or the whole address) and paste it back into the
   Ale TV page.

That's it. The client secret is used only during this sign-in and is not kept on the TV.

## Good to know

- **One sign-in per TV.** Tesla replaces the sign-in on every renewal, so two TVs sharing one
  sign-in would knock each other out. Connect each TV on its own (repeat step 4).
- **The free credit belongs to your developer app.** Every TV using the same app shares it.
  If you connect several TVs, they may pause near the end of the month.
- **A sleeping car** isn't woken up. Ale TV shows its last values and when they're from; it
  catches up the next time the car wakes on its own (driving, charging, or opening the Tesla app).
- **"Connect Tesla again"** means Tesla ended the sign-in (you changed your password, removed the
  app's access, or the TV was off for a long time). Repeat step 4.
- **To remove access**, remove the account on the Ale TV phone page, and you can also revoke the
  app at https://accounts.tesla.com under Security › Third-party apps.
