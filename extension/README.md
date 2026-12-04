# Novrant ATS Studio: send this job (Chrome extension)

Press the button on any job page. The extension reads the selected text (or the page's main text), opens
`novrantatsstudio.com/app` in a new tab and pre-fills the role, company and job description. Nothing is sent
anywhere else: the text travels in the URL fragment, which browsers never send to a server, and the app clears it after reading.

Permissions: `activeTab` (only the tab you press the button on) and `scripting` (to read that page's text).

Try it: chrome://extensions → Developer mode → Load unpacked → pick this folder.
Publish: add 128x128, 48x48 and 16x16 PNG icons, zip this folder, upload to the Chrome Web Store
developer dashboard (one-time US$5 fee, review usually takes a few days).
