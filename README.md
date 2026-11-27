# Rank Together

A small party game for up to 4 players on the same Wi-Fi. Everyone ranks their **top N**
choices (you choose N) from a list. The rankings are revealed side by side, and any rank
where **all players agree** is locked into a shared "Confirmed outcome". Keep playing rounds
until the confirmed outcome is complete, or until the admin is happy with it.

Runs on Windows, macOS and Linux with Node.js. No database and no accounts.

## Quick start

You need one computer to run the game (Windows, macOS or Linux). Players join from their
phones or other computers on the **same Wi-Fi**. They don't install anything.

### 1. Install Node.js (one time)

Download the **LTS** version of [Node.js](https://nodejs.org) (20 or newer) and run the
installer, accepting the defaults. On Linux, your package manager's Node is often too old; use
the installer from nodejs.org or [nvm](https://github.com/nvm-sh/nvm) instead.

Then close and reopen any terminal windows. To check it worked, open a terminal (step 3) and run:

    node -v

It should print `v20` or higher.

### 2. Get the code

On GitHub, click **Code → Download ZIP**, then unzip it:

- **Windows:** right-click the ZIP → **Extract All**. Don't run it from inside the ZIP.
- **macOS:** double-click the ZIP.
- **Linux:** use your file manager, or `unzip` in a terminal.

(If you know Git, you can `git clone` the repository instead.)

### 3. Open a terminal in the project folder

The project folder is the one that contains `package.json` and `server.js`.

- **Windows:** open the folder in File Explorer, click the address bar, type `cmd` and press
  Enter.
- **macOS:** open **Terminal** (Spotlight → "Terminal"), type `cd ` (with a space), drag the
  project folder onto the window, and press Enter.
- **Linux:** right-click inside the folder → **Open in Terminal**, or `cd` to it.

### 4. Install the dependencies (one time)

    npm install

This downloads what the game needs into a `node_modules` folder. It needs an internet
connection and takes a minute or less.

### 5. Set your choices (optional)

The game runs without this, using a small sample list of 4 choices. To use your own, create
your settings file by copying the example, then edit it:

    copy .env.example .env        (Windows, Command Prompt)
    cp .env.example .env          (macOS / Linux)

Open `.env` in a plain-text editor and change the `CHOICES` line:

    notepad .env                  (Windows)
    nano .env                     (macOS / Linux; save with Ctrl+O then Enter, quit with Ctrl+X)

Or open the project folder in VS Code. See [Settings](#settings-env) for all the options.

Tips: the file must be named exactly `.env`, not `.env.txt`. Files starting with a dot are
hidden by default in Finder (press Cmd+Shift+. to show them) and in many Linux file managers
(Ctrl+H).

### 6. Start the game

    npm start

Leave this window open while you play. It lists the loaded choices and the addresses to open:

- On the computer running the game: `http://localhost:3000`
- On phones: the `http://192.168.x.x:3000` address it prints (the exact numbers differ; they
  must be on the same Wi-Fi). If several addresses are listed, try the one for your Wi-Fi
  connection first.

The first time you start it, Windows or macOS may ask whether to allow Node.js to accept
network connections. Choose **Allow** (on Windows, tick **Private networks**), or phones won't
be able to connect.

To stop the game, press **Ctrl+C** in the terminal window. To start it again later, repeat
steps 3 and 6 (you don't need to repeat the others).

## How a game works

1. Each player opens the address and enters a name. The first player in is the admin (👑).
2. The admin taps **Start game** once everyone has joined. The player list is then locked.
3. Each round, every player fills their top N places (N is `RANK_SIZE`) and submits. They can change their answer
   until everyone has submitted.
4. When the last player submits, all rankings are shown side by side. Ranks where everyone
   agreed (green) go into the Confirmed outcome, filling an empty rank or replacing the
   old value.
5. The admin can then start a new round (earlier confirmed ranks are kept), or make **one
   change per round** to the confirmed ranks: swap two ranks, or set a rank to a different
   choice. A choice can only appear once, so setting it removes it from its old rank.
6. The admin can reset the game back to the lobby at any time.

### How players rank

Tap choices in order of preference to fill the ranks (tap your favourite first). Press
and hold a row to drag it to a different rank. Tap ✕ to remove one, then tap another choice
to take its place. Submit is enabled once every rank is filled.

## Host / presenter screen

Open `http://localhost:3000/host` (or `http://192.168.x.x:3000/host` from another device),
for example on a laptop connected to a projector. It is read-only: it takes no seat and has
no buttons, and you can open several at once.

- **Lobby:** how many players have joined (e.g. 3 / 4) and their names.
- **Round in progress:** who has submitted and who is still thinking. Nobody's ranking is
  shown yet.
- **Results:** the confirmed outcome (updated live, including the admin's changes) and every
  player's ranking side by side, with agreed ranks in green.

## Settings (.env)

Settings live in a file named `.env` in the project folder. After editing it, restart the game
(Ctrl+C, then `npm start`). The file is git-ignored; `.env.example` is the template.

    CHOICES=Gryffindor, Hufflepuff, Ravenclaw, Slytherin
    RANK_SIZE=4
    PORT=3000

- `CHOICES`: comma-separated, at least 2 and at least `RANK_SIZE`, unique, 60 characters or fewer
  each. Add as many as you like. Players always see them in alphabetical order, whatever order you type them in.
- A name containing a comma: write the whole list as JSON, e.g.
  `CHOICES=["Red, Dark", "Blue", "Green"]`.
- `RANK_SIZE`: how many places each player ranks, a whole number from 1 up to the number of
  choices. Optional: if you leave it out, every choice is ranked.
- If something is wrong (fewer choices than `RANK_SIZE`, duplicates), the game refuses to start
  and says why.
- Real environment variables override the file, e.g. PowerShell: `$env:PORT=3001; npm start`,
  or macOS / Linux: `PORT=3001 npm start`.
- The maximum number of players (4) is a constant at the top of `server.js`.

## Troubleshooting

**Phones can't connect**

- Check the phone is on the same Wi-Fi as the computer (not mobile data, and not a separate
  guest network), and that you typed the address exactly as the terminal printed it.
- Allow the port through the computer's firewall:
  - Windows (PowerShell as Administrator):

        New-NetFirewallRule -DisplayName "Rank App" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow

    Also set your Wi-Fi network profile to **Private** (Settings > Network & internet > Wi-Fi >
    your network).
  - macOS: System Settings > Network > Firewall. If it is on, allow incoming connections for
    Node.js (or turn the firewall off while you play).
  - Linux: if you use `ufw`, run `sudo ufw allow 3000/tcp`. On Fedora-style systems, use
    `sudo firewall-cmd --add-port=3000/tcp`.
- Guest Wi-Fi or "AP client isolation" on the router blocks device-to-device traffic. A VPN on
  the computer can also get in the way.

**`node` or `npm` is not recognized / command not found**

Node.js isn't installed or the terminal was opened before installing. Install it (step 1),
close all terminal windows and open a new one.

**Windows PowerShell says "running scripts is disabled" when you run `npm`**

Use **Command Prompt** (`cmd`) as in step 3, or run `npm.cmd install` and `npm.cmd start`.

**`EADDRINUSE` (port already in use)**

Another copy of the game, or another program, is using port 3000. Close the other terminal
window running the game, or set a different `PORT` in `.env` (e.g. `PORT=3001`) and use that
number in the addresses.

**"CONFIG ERROR" when starting**

The message says what is wrong with `.env` (for example fewer choices than `RANK_SIZE`, or a
duplicate choice). Fix it and run `npm start` again.

## Security notes

This is built for a group of friends on one local network:

- There are no passwords or accounts. Anyone who can reach the address can join while seats
  are free, names are self-chosen, and the `/host` screen is visible to anyone who can reach it.
- **Do not expose it to the internet.** Tunnelling tools such as ngrok or cloudflared give the
  game a public address that anyone with the link can use. If you ever use one, do it briefly,
  with people you trust.
- Game state lives in server memory. Restarting the server resets everything.

## Testing alone

Open several tabs: `http://localhost:3000/?as=1`, `/?as=2`, `/?as=3`, `/?as=4`. Each `as`
value is a separate player. Add `/host` in another tab to watch the host screen.

## Contributing

Changes are made by pull request: fork the repository, make your change on a branch, and open
a pull request against `main`.

## AI assistance

This project was built with the assistance of [Claude](https://claude.ai), an AI model made by
Anthropic.

## License

[MIT](LICENSE)
