# Mobile layout checks

These are rendered screenshots of a fictional household. Open each image for the full-size view. Dates and amounts depend on the fixture and the test date.

| Home · WebKit | Budget · WebKit | Wealth · Chromium | Night · Chromium |
| --- | --- | --- | --- |
| ![Home](reference/webkit-393-light-Home.png) | ![Budget](reference/webkit-393-light-Budget.png) | ![Wealth](reference/chromium-393-light-Wealth.png) | ![Dark home](reference/chromium-430-dark-Home.png) |

[Insights · WebKit](reference/webkit-393-light-Insights.png) · [Budget in dark mode · Chromium](reference/chromium-430-dark-Budget.png)

## Run the checks

Use a local production build with placeholder Firebase settings. Playwright runs each viewport in a fresh context with a fictional household. Page requests outside the local origin are blocked. The tests exercise layout in browser engines and simulate less space for the keyboard by resizing the viewport.

From the project root, after installing the app dependencies, run the following in a terminal.

```sh
NEXT_PUBLIC_FIREBASE_API_KEY=demo-key NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-budget NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-budget.firebaseapp.com npm run build
npm start -- --hostname 127.0.0.1 --port 3275
```

In another terminal with Node 24, install the browser tooling separately from the app and run both suites.

```sh
npm install --prefix .next/mobile-tools playwright
export NODE_PATH="$PWD/.next/mobile-tools/node_modules"
.next/mobile-tools/node_modules/.bin/playwright install chromium webkit
node tests/mobile/layout.cjs chromium
node tests/mobile/layout.cjs webkit
```

Set `SHOTS` to an output directory for screenshots, `PORT` to change the localhost port, or `BROWSER_PATH` to use an existing matching browser executable.

Before release, check the installed app on physical iOS and Android devices with native keyboards, display zoom, notches and system gestures.

Run `npm test` with Node 24 for the full regression suite. The build and test scripts generate the backup validator from the BudgetData model. Restart the development server after changing the model.

The 393px checks also reject an invalid backup, cancel a preview, import a fictional household from a file, then restore its original debts and household name from the local recovery copy.
