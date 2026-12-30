# Zone Out

**31 enter. 1 walks out.**

Zone Out is a top-down cartoon battle royale that runs in the browser. You fly over a big, freshly generated map with 30 bots (alone, or in a Duo or Squad with bot teammates), jump out where you like, glide down, loot towns and supply drops, merge weapons into higher rarities, outrun the shrinking storm and try to be the last one standing, with a giant boss on the loose if you turn on Boss Mode. Between matches you level up, earn coins, complete daily and weekly challenges and dress your character in cosmetics, all saved offline in your browser.

It uses plain HTML, CSS and JavaScript on an HTML5 Canvas, with no frameworks, no build step, no image files and no audio files. Every sprite is drawn in code and every sound is synthesised with the Web Audio API.

## How to run

Double-click `index.html`. It opens in your browser and works straight from the file, with no server or install.

A recent Chrome, Edge or Firefox works best. The cartoon fonts (Lilita One and Nunito) load from Google Fonts when you're online. Offline, the game falls back to system fonts and still works.

## Online multiplayer

Play with your friends online in Solo, Duos, Squads or Boss Mode. Empty spots are filled with bots, so a match always has the full 32 players.

Online play needs a small server program. It runs the real match (players, bots, bullets, loot, the storm and the boss) and sends updates to every browser. It also hands out the game itself, so your friends only need a web address. The server needs [Node.js](https://nodejs.org) 18 or newer and nothing else: there are no packages to install.

Single player doesn't need the server. Double-clicking `index.html` still works exactly as before.

### Playing a match with friends

1. Start the server (see below) and open the address it prints.
2. Press **Multiplayer**, type your name and press **Create Lobby**. You get a 4-letter join code.
3. Your friends open the same address, press **Multiplayer**, type the code and press **Join**.
4. As the host, you pick the mode, Boss Mode, bot difficulty and map. Everyone sees the settings. In Duos and Squads, each player picks a team. Players on the same team drop together.
5. Everyone else presses **Ready**. Once they all have, you press **Start Match**.

Everything from single player works online: the drop, loot, chests, loot boxes, merging, the storm, match events, Mythics, knockdowns and revives, spectating your teammates, and a kill feed with everyone's real names. You earn XP, coins and challenge progress as usual, saved in your own browser.

A few things are different online:

- **No pausing.** Esc still opens the menu, but the match carries on.
- **Back to Lobby.** After a match, **Back to Lobby** returns everyone to the same lobby for another round.
- **End Match.** Once every human player is out (only bots left fighting), the host gets an **End Match** button next to Results and Play Again. It ends the match for everyone straight away, with the results screen as usual, instead of waiting for the bots to finish.
- **Reconnecting.** If your connection drops or you refresh the page, the game reconnects you to your match by itself. While it's reconnecting, a notice shows at the top of the screen. Your character stays in the match in the meantime.
- **Ping.** Your round trip time to the server shows in the top left corner during a match: white under 120 ms, yellow up to 250 ms, red above that.
- **Connection stats (N).** Press **N** in an online match for a panel that tells a slow computer apart from a bad connection. *This computer:* frame rate, the slowest frame, and how long drawing and the game take each frame. *Connection:* ping (typical, and its low and high), how many updates arrive each second out of how many the server sends, how unevenly they arrive and how many long gaps there were, how often other players froze because no newer update had arrived, how often you were pulled back to where the server says you are, and the download speed. A yellow line at the bottom says which one looks like the problem. Red lines are the ones out of the normal range.
- **Testing a bad connection.** Never test multiplayer straight on localhost: with no delay and a fast computer, lag doesn't show. Start the server with `ZONE_OUT_SIM=1` to give every player an 80 to 150 ms ping, 20 to 50 ms of jitter and 1 to 3% lost messages, and to hold the server to a free host's share of a CPU (`server/badnet.js` lists the settings). `node tests/lag/lag.mjs mytest . 8093` plays a match that way in two Chrome windows, logs every position drawn, and reports freezes, jumps, pull-backs, ping and server update times. Give it an `https://` address instead of `.` to test the real server.

### Running the server on your computer (friends on the same Wi-Fi)

Open a terminal (PowerShell on Windows) in the `zone-out` folder and run:

```
node server/server.js
```

It prints two addresses:

```
Zone Out server is running.
  On this computer:      http://localhost:8080
  On the same Wi-Fi:     http://192.168.1.47:8080
```

You open the first address. Friends on the same Wi-Fi open the second one. To use a different port, run `node server/server.js 3000`. To stop the server, press Ctrl+C.

**On Windows**, the first time you run the server a firewall prompt asks about Node.js. Tick **Private networks** and press **Allow**. If you missed the prompt and friends can't connect, run this once in a PowerShell window opened as administrator:

```
New-NetFirewallRule -DisplayName "Zone Out" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow
```

**On a Mac**, press **Allow** when macOS asks whether Node may accept incoming connections.

### Hosting from your own PC, with a link friends anywhere can open (Windows)

The quickest way to host for friends who aren't on your Wi-Fi, with no accounts and no router settings. Your PC runs the match, and a free Cloudflare "quick tunnel" gives it a temporary public `https://` link.

1. In the `zone-out` folder, double-click **Host Zone Out.bat**.
2. The first time, it installs Cloudflare's small tunnel program (`cloudflared`) and asks for an online dev controls password (press Enter for none). The password is saved encrypted for your Windows account.
3. A link like `https://some-random-words.trycloudflare.com` appears in the window, already copied to your clipboard. The game also opens in your browser.
4. Send the link to your friends. Everyone opens it, presses **Multiplayer**, and joins your lobby code as usual. Friends on your Wi-Fi can use the faster local address it also shows.
5. Keep the window open while you play. Press **Enter** in it to stop hosting.

Good to know:

- **The link changes every time** you start it, so send the new one each time.
- **Your PC must stay on and awake** while people play. Ping is best for you and for friends who live nearby.
- It runs at 60 updates a second, since your PC has CPU to spare. That cuts the wait for the next update, so the ping your friends see is about 10-15 ms lower than at 30 (and about 20 ms lower than Render's 20). Each friend needs about 75 KB/s (0.6 Mbps) of your upload speed.
- If you close the window with the X instead of pressing Enter, the server keeps running hidden until the next time you start it (it cleans up then), or until you restart the PC.
- To change the dev password, delete `%LOCALAPPDATA%\ZoneOut\dev-password.txt` and start it again. Logs are in the same folder.

### Running the server on a Raspberry Pi

A Raspberry Pi 4 or 5 running Raspberry Pi OS can host matches for the whole house.

1. Install Node.js on the Pi:

   ```
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   node --version
   ```

2. Copy the game folder from your computer to the Pi. Run this on your computer, from the folder that contains `zone-out`:

   ```
   scp -r zone-out pi@raspberrypi.local:~/
   ```

   Replace `pi` with your username on the Pi.

3. Start the server on the Pi:

   ```
   cd ~/zone-out
   node server/server.js
   ```

   Then open the "same Wi-Fi" address it prints, for example `http://192.168.1.60:8080`.

4. Optional: start the server automatically whenever the Pi turns on. Create a service file:

   ```
   sudo nano /etc/systemd/system/zone-out.service
   ```

   Paste in this text, replacing `pi` with your username:

   ```
   [Unit]
   Description=Zone Out game server
   After=network-online.target

   [Service]
   User=pi
   WorkingDirectory=/home/pi/zone-out
   ExecStart=/usr/bin/node server/server.js
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```

   Save the file and turn the service on:

   ```
   sudo systemctl daemon-reload
   sudo systemctl enable --now zone-out
   systemctl status zone-out
   ```

   To read the server's output, run `journalctl -u zone-out -f`.

### Hosting online for free, so friends can join from home

The best free host for this right now is [Render](https://render.com). Its free web services support WebSockets, which the game needs, and it builds the game straight from GitHub. The project already has everything Render needs:

- `render.yaml` describes the service.
- `Dockerfile` describes how to build it.

You do this once. After that, updating is two clicks.

Free hosting has one catch. A free Render server goes to sleep after 15 minutes with no visitors. The next person to open the link wakes it up, which takes about a minute. After that, it's fast.

**Part 1: put the game on GitHub**

1. Make a free GitHub account at [github.com/signup](https://github.com/signup).
2. Install [GitHub Desktop](https://desktop.github.com) and sign in with that account.
3. In GitHub Desktop, choose **File > Add local repository**. Pick your `zone-out` folder (the one with `index.html` and `render.yaml` in it).
4. GitHub Desktop says the folder isn't a repository yet. Click **create a repository**, keep the name `zone-out`, and press **Create Repository**.
5. Press **Publish repository**. You can tick **Keep this code private**, since Render can still see private repositories once you allow it. Press **Publish Repository**.

**Part 2: deploy it on Render**

1. Go to [render.com](https://render.com), press **Get Started**, and sign up with **GitHub**. Using the same account makes connecting easy.
2. In the Render dashboard, press **New +** then **Blueprint**.
3. Press **Connect GitHub** if Render asks. Allow it to see your `zone-out` repository: picking "Only select repositories" and choosing `zone-out` is fine.
4. Pick the `zone-out` repository. Render reads `render.yaml` and shows one service called **zone-out** on the **Free** plan.
5. Render asks for a value for **ZONE_OUT_DEV_PASSWORD**. This is your online dev controls password (see Dev controls below). Type one, or leave it empty to turn dev controls off online.
6. Press **Apply** (or **Deploy Blueprint**). The first build takes a few minutes. Wait until the service says **Live**.
7. Open the **zone-out** service. Its address is at the top, something like `https://zone-out-ab12.onrender.com`. Open it, press **Multiplayer**, and send the link and your lobby code to your friends.

**Part 3: updating it later**

1. Change whatever you like in the `zone-out` folder.
2. In GitHub Desktop, your changes show on the left. Type a short summary at the bottom left, press **Commit to main**, then press **Push origin** at the top.
3. Render notices the push and deploys the new version by itself, in about two minutes. You can watch it on the service's **Events** page. Anyone playing should refresh the page afterwards. A match that's running while the new version goes live is ended.

To change the online dev password, open the service on Render, go to **Environment**, edit **ZONE_OUT_DEV_PASSWORD** and press **Save Changes**. Render restarts the server with the new password.

**Other hosts.** The `Dockerfile` works on any host that runs Docker containers and allows WebSockets. To try the container on your own computer:

```
docker build -t zone-out .
docker run -p 8080:8080 -e ZONE_OUT_DEV_PASSWORD=pick-a-password zone-out
```

**No account at all: a Cloudflare quick tunnel.** This gives the server on your computer a temporary public address.

1. Install `cloudflared`:
   - **Windows:** `winget install --id Cloudflare.cloudflared`
   - **Mac:** `brew install cloudflared`
   - **Raspberry Pi and Linux:** see the [download page](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
2. Start the game server in one terminal:

   ```
   node server/server.js
   ```

3. Start the tunnel in a second terminal:

   ```
   cloudflared tunnel --url http://localhost:8080
   ```

It prints an address like `https://some-random-words.trycloudflare.com`. Send that to your friends. The address changes every time you start the tunnel, and it only works while both programs are running.

### Hosting on Oracle Cloud's free server (faster, always on)

Oracle Cloud's "Always Free" plan gives you a much stronger server than Render's free plan: up to 4 CPU cores that never go to sleep. It can run matches at 30 updates a second with room to spare, and you can put it on the US East Coast for low ping. It takes about 30 minutes to set up the first time. After that, one script does all the work, including a free `https://` link.

**Part 1: make an Oracle Cloud account**

1. Go to [oracle.com/cloud/free](https://www.oracle.com/cloud/free/) and press **Start for free**.
2. Fill in your details. Oracle asks for a credit or debit card to check you're a real person. The Always Free resources used here aren't charged.
3. **Home Region:** pick the one closest to you and your friends, for example **US East (Ashburn)**. You can't change this later, and free servers can only run in your home region.
4. Finish signing up and sign in to the Oracle Cloud console.

**Part 2: create the server**

1. In the console, open the menu (top left) and go to **Compute > Instances**, then press **Create instance**.
2. **Name:** `zone-out`.
3. **Image and shape:** press **Edit**.
   - **Image:** press **Change image**, pick **Canonical Ubuntu** (the newest version) and confirm.
   - **Shape:** press **Change shape**, pick **Ampere**, then **VM.Standard.A1.Flex**. Set **2 OCPUs** and **12 GB** of memory. Anything up to 4 OCPUs and 24 GB is free.
4. **Networking:** keep the defaults (a new virtual cloud network with a public subnet, and **Assign a public IPv4 address** turned on).
5. **Add SSH keys:** choose **Generate a key pair for me** and press **Save private key**. Keep that `.key` file safe: it's how you get into the server.
6. Press **Create**. After a minute or two the instance says **Running**. Copy its **Public IP address**, for example `129.146.1.2`.

If Oracle says it's **out of capacity** for that shape, try a different **Availability domain** on the same page, try 1 OCPU and 6 GB, or try again later. Free Ampere servers are popular, and spots open up all the time.

**Part 3: open the web ports**

Oracle blocks everything except SSH until you allow it.

1. On your instance's page, click the **Subnet** link (under Primary VNIC / Networking).
2. Open the **Security** tab (or **Security Lists**) and click the **Default Security List**.
3. Press **Add Ingress Rules** and fill in:
   - **Source CIDR:** `0.0.0.0/0`
   - **IP Protocol:** TCP
   - **Destination Port Range:** `80,443`
4. Press **Add Ingress Rules**.

**Part 4: connect and run the setup script**

1. On your computer, open PowerShell and connect to the server. Use the path of your `.key` file and your server's IP:

   ```
   ssh -i "$HOME\Downloads\ssh-key-2026-12-18.key" ubuntu@129.146.1.2
   ```

   Type `yes` when it asks whether to trust the server. If it says the key file's permissions are **too open**, run this once and try again (with your file's path):

   ```
   icacls "$HOME\Downloads\ssh-key-2026-12-18.key" /inheritance:r /grant:r "$($env:USERNAME):R"
   ```

2. You're now typing commands on the server. Download and run the setup script:

   ```
   curl -fsSL https://raw.githubusercontent.com/Braeden8878/Zone-out/main/deploy/oracle-setup.sh -o setup.sh
   bash setup.sh
   ```

3. It installs everything, which takes a few minutes. Partway through, it asks for the online **dev password** (nothing shows while you type; press Enter for none).
4. At the end it prints your link, something like `https://129-146-1-2.sslip.io`. Send it to your friends. The first visit can take up to a minute while the HTTPS certificate is set up.

To leave the server, type `exit`. The game keeps running, and it starts again by itself if the server restarts.

**Updating later**

1. Push your changes to GitHub (GitHub Desktop: **Commit to main**, then **Push origin**).
2. Connect to the server again (step 1 above) and run:

   ```
   bash setup.sh
   ```

   It downloads the newest version and restarts the game. Anyone playing should refresh the page, and a match that's running is ended.

**Handy commands on the server**

- `journalctl -u zone-out -f`: watch the game server's log (Ctrl+C stops watching).
- `sudo systemctl restart zone-out`: restart the game server.
- `sudo nano /etc/zone-out.env`: change the dev password (`ZONE_OUT_DEV_PASSWORD=...`) or the updates per second (`ZONE_OUT_TICK_RATE`). Save with Ctrl+O, Enter, Ctrl+X, then restart the game server.

**Good to know**

- Oracle can reclaim Always Free servers that sit almost completely idle for a week. If that worries you, upgrade the account to **Pay As You Go** under Billing. The Always Free resources stay free; you're only charged for anything beyond them.
- Your Render link keeps working alongside it, so you can use either.

### Playing from `index.html` against a server

The **Multiplayer** screen connects to whichever server the page came from. If you opened `index.html` as a file, or want to use another server, open **Server address** on the Multiplayer screen and type the server's address, for example `192.168.1.47:8080` or `https://zone-out-ab12.onrender.com`. Everyone must run the same version of the game as the server. The simplest way to make sure of that is for everyone to open the server's own address.

## Dev controls

Hidden cheats for messing around, in single player and online, behind a password.

**Where the button is.** There's a tiny dot in the **bottom left corner of the window**: 9 pixels wide, 5 pixels in from the left and bottom edges, in the same dark ink as the outlines at low opacity, so it looks like a speck. It's there on every screen and during matches. Click it and type the password.

**What it does** (once unlocked, until you reload the page):

- God mode (you take no damage, and get straight back up if you were knocked down)
- Infinite ammo
- A speed boost
- See everyone on the map and minimap
- Give yourself any weapon at any rarity (capped at the weapon's highest rarity)
- Teleport: press **Teleport**, then click a spot on the screen, the minimap or the big map (M)
- Spawn a supply drop next to you
- Kill all bots (except bots on your own team)
- Eliminate me (goes out like a storm elimination, for trying reboots and End Match)
- **Profile:** set your level (type one, or press a button for each level that unlocks a character) and add coins. This works in the menus too, so you can show unlocking characters in a demo. Each level gained gives its normal coins and Battle Pass items, and levels that unlock a character show the unlock popup.

The toggles carry over from match to match.

**Other players can't tell.** Online, the password goes only to the server, which compares it with its own setting and answers only you. Your cheat switches are never sent to other players' browsers. Supply drops look like any bonus drop, and bots you kill go out like storm eliminations. The radar only draws in your own browser.

**Single player password.** The default is `zoneout-dev`. **Change it.** The game only stores a salted SHA-256 hash of the password (in `js/config.js`, as `DEV.passwordHash`), never the password itself. To change it:

1. In the `zone-out` folder, run:

   ```
   node server/devhash.js "your new password"
   ```

2. It prints a line like `passwordHash: '1f3a...',`. Replace the `passwordHash` line in `js/config.js` with it.

Anyone who can read the game's files can still try to guess a short password against the hash, so pick something longer than a word or two.

**Online password.** The server reads it from the `ZONE_OUT_DEV_PASSWORD` environment variable. It's never in the game's files and never sent to other players. Without the variable, dev controls are off online. Anyone who knows the password can use them, not just the host. After 5 wrong guesses, an address is locked out for a minute.

- On Render: set it under **Environment** (see Part 3 above).
- On your own computer, in PowerShell:

  ```
  $env:ZONE_OUT_DEV_PASSWORD="your-online-password"; node server/server.js
  ```

- On a Mac, Linux or a Raspberry Pi:

  ```
  ZONE_OUT_DEV_PASSWORD="your-online-password" node server/server.js
  ```

- With the Pi service above: add the line `Environment=ZONE_OUT_DEV_PASSWORD=your-online-password` under `[Service]`, then run `sudo systemctl daemon-reload && sudo systemctl restart zone-out`.

When the server starts, it prints whether online dev controls are on.

## How online play works

- The server (`server/server.js`) is plain Node.js with no packages. Its WebSocket code is in `server/ws.js`.
- For each match, `server/sandbox.js` loads the game's own scripts (everything in `index.html` except `online.js`, `devPanel.js`, `graphics.js` and `characterFx.js`), and `server/world.js` runs a full match with them, 30 times a second.
- Browsers send their keys and mouse about 30 times a second, and at once when a key changes. The server sends back only what changed since its last update, packed by `js/netcode.js`. That comes to about 35 KB/s per player.
- Every browser builds the map itself from the match's seed. After that, only changes travel: a broken wall, an opened door, a picked-up item.
- **Prediction:** your own character moves the moment you press a key. Every update says where the server has you after your last input it played, and your browser redoes the later ones from there with the same `walk` code (`js/player.js`), so you're only corrected when something else moved you. Your own shots from regular guns also fire the moment you click: the flash, sound, recoil and bullet all happen in your browser straight away, using the same firing code and rate as the server. The server still decides what gets hit, and it doesn't echo those shots back to you. Bows, the minigun, burst guns, rockets and Mythics wait for the server, because their timing depends on a draw, spin-up or burst.
- **Interpolation:** everyone else is shown 0.09 to 0.35 seconds in the past, blended smoothly between server updates. Each browser picks the delay from how unevenly its own updates arrive.
- **A busy server:** the match never slows down. When the server is late it takes a longer step, and it settles on the most updates a second it can send evenly (20, 15, 12 or 10). Bots far from every player take fewer, bigger turns. Press **N** in a match to see the server's update rate and how long each one takes.
- Effects and sounds arrive as events. Hit markers, damage numbers and pickups that are only about you are sent only to you.
- Inventory, loot box and merge actions are sent to the server as commands. The server runs them with the same `runPlayerCommand` code that single player uses.
- The browser side lives in `js/online.js`: the lobby screens, the connection, prediction, interpolation and the ping readout. The dev cheats are in `js/dev.js`, which the server and single player share, and their panel is in `js/devPanel.js`.
- **Missing data never breaks drawing.** The server doesn't send things the browser works out for itself, like knockback and the walk cycle. The browser fills those in, and character drawing falls back to defaults for anything still missing, so a character can't be drawn as only their feet.

## A match, start to finish

1. **Lobby.** The main menu is the lobby: your character stands large in the middle on a pedestal, wearing your skin, hat, backpack and melee and holding the weapon you picked in the Armory, idling and turning slightly. Your level, XP bar and coins are in the top left. On the right pick the bot difficulty, Fair Traits and a mode (Solo, Duos, Squads, Boss Mode or Multiplayer), each with a short description, then press the big **Play** button in the bottom right to drop straight into a match. The nav bar along the top opens Locker, Shop, Armory, Characters, Challenges, Battle Pass, Stats, Settings and How to Play, each on its own screen with a Back button.
2. **Loading.** The game picks one of the eight themed maps at random, never the one you just played, and builds a brand new layout from a random seed. The loading screen shows the map name, a short description, the theme and the layout number.
3. **The flight.** Everyone rides a vehicle across the map in a random straight line: a hot air balloon over the forest, a flying bus over the desert, Santa's sleigh over Jingleberry Village and the North Pole Workshop, a seaplane over the island, a helicopter over the city, an airship over the volcano and a flying gingerbread train over Gumdrop Gulch. The minimap shows the flight path. Press **Space** to jump whenever you like the look of the ground below. If you wait too long you're thrown out at the end.
4. **Gliding.** Steer with **W A S D** while you float down for about eight seconds, and land wherever you choose. Hold **Shift** to dive: you fall about 2.6 times faster but steer only about half as well. Let go to glide normally again. An altitude meter on the left shows your height in metres and your fall speed, the camera zooms in smoothly as the ground gets closer, and diving adds speed lines and louder, brighter wind. The glider opens by itself at low altitude (the AUTO mark on the meter), so diving can never make you crash or take damage. Rusher bots dive to land first; the other bots glide normally.
5. **Looting and fighting.** Everyone lands with only a melee weapon that suits the map, so the first job is finding a gun. Open chests and presents, pick up floor loot, smash crates and grab supply drops for better weapons, heals and shields.
6. **The zone.** The storm closes in six phases. The first phase is long and quiet and only trims the edges, and each phase after that is shorter and hurts more (see Match length and pacing below). The final circle leaves a small safe spot rather than closing completely, so the last players have to fight it out. Once five or fewer players are left, bots head into the next circle as soon as it appears and never chase a fight out of the safe zone. The panel under the minimap shows the phase, a big countdown, a progress bar and the current storm damage.
7. **The end.** If you're eliminated, you spectate whoever got you. Press **Left/Right** or click to switch between the players still alive; the panel shows who you're watching and their kills. **Results** and **Play Again** buttons are there the whole time, and the results come up on their own once someone wins. The results screen shows your placement, kills, damage and time survived, any skins you unlocked, an animated XP breakdown, the coins you earned and any challenges you finished. Level-ups pop up with their rewards.
8. **Play Again.** Every Play Again button fully resets the match: players, bots, loot, chests, the storm, particles, timers and supply drops are all rebuilt from scratch on a new random map, never the same theme twice in a row.

Bots jump out at different moments and each one heads for its own landing spot, spread over the whole map with no two too close. For their first 75 seconds on the ground they loot around where they landed and only notice players who come close, so early fights are rare.

**Bots share the loot.** A bot carries less than you: 3 guns (Looters 4), half the ammo, only for guns it holds, and a small stack of each heal (`BOT_CARRY`). It needs a moment after every item, chest and loot box, so it can't hoover up a pile at once. Bots leave anything you are closer to within 450 px, and what spills from a chest you open or drops from someone you knock out is yours alone for 12 seconds (`BOT_LOOTING`). Teammates keep the same distance rule at 260 px. Supply drops and hot zone chests are still for anyone to fight over.

## Match length and pacing

A match lasts about 5 to 6 minutes. In bots-only test matches across all eight maps, matches lasted 5:16 to 5:36.

Matches used to end after about 2 minutes, and the storm wasn't the reason: in test matches it never killed anyone and was still waiting in phase 3 or 4 when the match ended. The lobby emptied because bots fought from the moment they landed. Too many landed in the same high loot compound, every bot took on every enemy it saw, the first Ultimate Drop pulled everyone into one brawl, and the last-players hunt started early. These were fixed at the source:

- **Spread-out landings:** at most 3 bots land in each high loot compound, each in its own corner.
- **Picking fights:** for the first 3½ minutes a bot only starts a fight with someone within about 300 px, or when it's shot first. After that, how far it will go out of its way depends on its personality (about 520 px for Looters, 900 px for Campers, 1,100 px for Rushers). Rushers don't go hunting until 3:20.
- **Moving around:** instead of standing still, bots travel between named locations they haven't visited yet, spread out so they don't all go to the same place.
- **Retreating:** hurt bots back off and heal earlier, and bots hit each other softer than they hit you (`CONFIG.botVsBotDamage`).
- **Endgame:** the "only five left, hunt them down" mode doesn't start before 5:00.

**Storm phases** (wait, then shrink, all at normal speed):

| Phase | Wait | Shrink | Circle | Damage |
| --- | --- | --- | --- | --- |
| 1 | 1:40 | 40 s | 75% (only trims the edges) | 1/s |
| 2 | 55 s | 35 s | 50% | 2/s |
| 3 | 40 s | 30 s | 30% | 4/s |
| 4 | 25 s | 25 s | 15% | 6/s |
| 5 | 18 s | 20 s | 6.5% | 9/s |
| 6 | 12 s | 16 s | 2.5% | 12/s |

The early game is for looting. The squeeze in phases 2 to 4 brings the middle-of-the-match fights, and the last one or two minutes are a tight final circle. The storm still speeds up as players are knocked out (up to twice as fast), but it is capped so the last circle can never close before 5:45 (about 4:10 with the Fast Storm modifier). That way a quick lobby can't make the match short.

**Mid-match action:** there are 30 bots. Besides the regular supply drops, an extra drop lands right after each of the first three storm shrinks. Match events (hot zone, bounty, storm surge) start 80-105 seconds in and repeat every 70-95 seconds, and the Ultimate Supply Drop arrives after the second shrink.

Every timing and count is in `js/config.js`: `CONFIG.botCount`, `CONFIG.lootGracePeriod`, `CONFIG.botVsBotDamage`, `PACING`, `ZONE_PHASES`, `STORM_SCALING`, `ENDGAME`, `SUPPLY_DROP`, `MATCH_EVENTS`, `ULTIMATE_DROP` and `HIGH_LOOT.maxBotsPerSite`.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim |
| Left click | Shoot (hold for automatic weapons, hold and release for the bow) |
| R | Reload |
| Space | Jump out of the flight |
| Shift (hold) | Dive while gliding: fall faster with less steering. The glider opens by itself near the ground |
| E | Pick up an item, open a chest, or open and close a door |
| E (hold) | Revive a knocked-down teammate (Duos and Squads) |
| 1 - 5 / mouse wheel | Switch gun slot |
| Q | Melee weapon in Solo. In Duos and Squads: ping the spot under your cursor (snaps to a nearby enemy or item) |
| V | Melee weapon (all modes) |
| Middle mouse | Ping (Duos and Squads) |
| G (hold) | Aim a grenade with an arc and landing marker; release to throw |
| F | Use the best heal for the moment (highlighted in the heals bar) |
| X | Drop the gun you're holding |
| Tab or I | Open the full inventory |
| M | Full map with every named location |
| B | Emote (pick which one in the Locker). Also works in the lobby and Locker |
| Esc | Pause (or close the map or inventory) |
| Left / Right or click | Switch player while spectating |

Ammo is picked up automatically when you walk over it. If all five weapon slots are full, picking up a weapon swaps it with the one you're holding.

## Rarity tiers

| Tier | Colour | Damage | Reload time | Magazine |
| --- | --- | --- | --- | --- |
| Common | Gray | x1.00 | x1.00 | x1.00 |
| Uncommon | Green | x1.08 | x0.93 | x1.12 |
| Rare | Blue | x1.17 | x0.86 | x1.25 |
| Epic | Purple | x1.27 | x0.79 | x1.38 |
| Legendary | Gold | x1.38 | x0.72 | x1.50 |
| Mythic | Red, shimmering | x1.50 | x0.66 | x1.62 |

Loot on the ground is a round token with a ring in its rarity colour. Walk near it and its name label appears. Epic and Legendary items also send a coloured beam of light into the sky, so you can spot them from a distance. The rarity colour also shows on the hotbar and inventory borders, pickup popups and bullet tracers.

## Weapons

Every gun comes in Common to Legendary unless the table says otherwise; Mythic is a separate, very limited tier (see Mythic weapons). Each map also has one special weapon that only drops there.

| Weapon | Ammo | Role |
| --- | --- | --- |
| Pistol | Light | Accurate and quick to handle. A solid first gun. |
| Revolver | Heavy | Slow, heavy hitting pistol. Two clean shots break most shields. |
| SMG | Light | Sprays fast at close range, falls apart at a distance. |
| Shotgun | Shells | Eight pellets with a big shove. Wins almost any fight up close, useless far away. |
| Double Barrel | Shells | Two huge back-to-back blasts that knock people off their feet, then a long reload. |
| Assault Rifle | Medium | Automatic all-rounder that works at almost any range. |
| Burst Rifle | Medium | Three-round bursts that reward steady aim at mid range. |
| Minigun | Light | Spins up before it fires, then shreds. Slows you right down while firing. Rare or better. |
| Sniper | Heavy | Huge damage at long range, zooms your view out. Rare or better. |
| Bow | Arrows | Hold to draw, release to fire. A full draw hits hard and flies far; a rushed shot drops short. |
| Crossbow | Arrows | Silent, fast bolt. Doesn't reveal you in bushes and leaves no shot ping on the minimap. |
| Rocket Launcher | Rockets | Slow rocket with a smoke trail and a big blast that flattens cover. Epic and Legendary only, very rare ammo. |
| Hive Launcher | Beehives | Timber Trails and Coconut Cove special. Bursts into a bee swarm that stings anyone who stays inside. |
| Scorpion Stinger | Stinger Darts | Sunscorch Canyon and Magma Peak special. Venom darts that keep hurting for a few seconds. |
| Snowball Launcher | Snowballs | Jingleberry Village and Gumdrop Gulch special. Packed snowballs that briefly slow whoever they hit. |
| Gift Launcher | Gift Bombs | North Pole Workshop special. Lobs exploding presents with splash damage. Rare or better. |

Balance comes from tradeoffs rather than raw damage: the hardest hitters are slow, have tiny magazines, long reloads, rare ammo or slow you down. Every number lives in `js/config.js`.

Gunshots flash briefly on everyone's minimap (except the crossbow), so loud fights draw attention.

**Shotguns.** Both shotguns are built to win close fights. Every pellet does full damage out to a set distance (210 px for the shotgun, 170 px for the double barrel), then fades to 30% (25%) by the end of its range, so they are weak at long range. Each pellet also shoves the target back, so a point-blank blast knocks people off their feet. The heavier blast has a deep thump, a muzzle cloud of smoke and sparks, and a bigger screen kick. In scripted 1v1 duels with Rare guns, the shotgun beat an SMG 14-0 at 140 px and 12-2 at 200 px, but lost 0-8 at 450 px. The double barrel won 12-0 at 150 px and lost 0-8 at 420 px.

| Gun | Pellets | Damage per pellet | Fire rate | Spread | Magazine | Full damage to |
| --- | --- | --- | --- | --- | --- | --- |
| Shotgun | 8 | 14 | 1.35 shots/s | 0.17 rad | 5 | 210 px |
| Double Barrel | 9 | 16 | 4.5 shots/s (2 shells) | 0.24 rad | 2 | 170 px |

## Mythic weapons

Mythic weapons are meant to change a match without making anyone unbeatable:

- **Rare:** at most 2 exist in a match (`MYTHICS.maxPerMatch`). They come from the Ultimate Supply Drop (1 or 2 per match, after the second storm shrink) or, rarely, from merging two Legendaries. A merge only works while the match has room for another Mythic, and a Mythic made by merging can cancel the second drop.
- **Limited:** each one carries its own charges that ammo can't refill. Merged Mythic guns come with a set number of spare shots (`MYTHICS.mergeCharges`). A spent Mythic is scrap and isn't dropped in loot boxes.
- **Announced:** when anyone gets a Mythic (from a drop, a merge, the floor or a loot box), the kill feed shows "*name* got *weapon*" with a rainbow border, a horn plays, and the holder gets a pulsing star on everyone's minimap and full map for 8 seconds.
- **Special to hold and fire:** every Mythic has an animated model, energy rings sliding down the barrel, sparks circling it, a pulsing glow in its own colour, and a steady stream of sparkles while held. Each shot fires a coloured shockwave at the muzzle, a light flash, heavier screen shake and a tinted flash at the screen edges (also when someone fires one right next to you), along with the weapon's own sound plus a magical shimmer.
- **A unique kill effect:** lightning strikes from the sky (Storm Caller), the body implodes into a tiny black hole (Singularity, Gravity Gun), it breaks into floating fragments (Railgun), it shatters into ice with spikes (Frost Nova Staff), a fire pillar shoots up (Meteor Marker), it's sliced in two (Ricochet Disc Launcher), it bursts into pixels (Drone Launcher), it pops like confetti (Shrink Ray), or a rainbow starburst appears (merged Mythic guns). Every one plays a Mythic kill chime.

| Mythic | Charges | What makes it unique |
| --- | --- | --- |
| Storm Caller | 32 shots | Lightning that jumps from the first enemy hit to up to 3 more nearby. |
| Singularity Launcher | 3 shots | Opens a black hole that drags everyone in, then collapses with a blast. |
| Railgun | 9 shots | An instant beam through walls and everyone in its path. |
| Frost Nova Staff | 6 blasts | An ice orb that bursts on impact and freezes everyone within 190 px solid for 2 seconds. Frozen players can't move, aim, shoot, heal or throw. |
| Gravity Gun | 5 shots | Opens a gravity well that pulls players, loot and grenades toward it for 1.1 seconds, then flings everything outward with a hit of damage. |
| Meteor Marker | 3 beacons | Throw a beacon to where you aim. A red target marks the spot, and 2.2 seconds later a meteor streaks in and explodes over a huge area, flattening cover. It can hurt you too. |
| Ricochet Disc Launcher | 30 discs | Spinning saw discs that cut through everyone in their path and bounce off walls up to 4 times, able to hit people again after each bounce. |
| Drone Launcher | 2 drones | Launches a small attack drone that circles you for 15 seconds and shoots the nearest enemy it can see. |
| Shrink Ray | 12 zaps | Shrinks the target for 5 seconds: smaller, 40% slower and dealing only half damage. |
| Merged Mythic guns | Magazine plus 8-60 spare | The Mythic version of the revolver, SMG, shotgun, assault rifle, burst rifle, sniper or bow: x1.5 damage, faster reloads and bigger magazines. |

**Bots use every Mythic properly.** They keep clear of their own blast, open a fight with a Meteor Marker on someone spotted at range and aim where the target is heading, and launch a drone as soon as a fight starts but never a second while one is still flying. They don't waste a freeze on someone already frozen or a shrink on someone already shrunk. Every Mythic stat, charge count, freeze and shrink time, radius and how much bots value each one is in `js/config.js` (`WEAPONS` and `MYTHICS`).

### Weapon models

Every weapon is drawn in `js/weaponModels.js`, one function per weapon, built from separate parts (barrel, body, grip, stock, magazine, sights) with the same thick ink outline as the rest of the game. The rarity colour appears as an accent stripe, magazine band or trim, and glows on Epic and Legendary. The same model code draws the gun in your hands, on the hotbar, in the inventory, in How to Play and on loot tokens. Each gun has its own recoil kick, a muzzle flash sized to it, shell casings where it makes sense, and a reload animation: magazines drop out and slide back in, shotguns load shells, the double barrel breaks open, the revolver swings its cylinder out, the bow draws and nocks a new arrow and the minigun's barrels spin.

### Melee

Everyone lands with a melee weapon that fits the map: a hatchet in Timber Trails, a shovel in Sunscorch Canyon, a candy cane in Jingleberry Village, a toy mallet in the North Pole Workshop, a paddle in Coconut Cove, a crowbar in Rustwater City, a pickaxe in Magma Peak and a rolling pin in Gumdrop Gulch. If you equip a melee skin in the Locker (frying pan, wrench, toy sword, giant lollipop or guitar), you land with that instead. Skins only change the look; every melee weapon hits the same. Press **Q** (or scroll to it) and click to swing. The swing hits everything in a short arc in front of you for 30 damage, knocks targets back and breaks crates, trees and other breakable props. Bots fight with theirs until they find a gun.

### Throwables

Frag and smoke grenades drop as loot in every rarity and sit in their own slot (**G** on the hotbar). Higher rarities hit harder or last longer. Hold **G** to see the throw arc and landing marker, then let go to throw. Grenades bounce off walls and props.

- **Frag Grenade:** explodes after a short fuse, damaging players and breaking objects in a radius, with screen shake.
- **Smoke Grenade:** releases a thick cloud that blocks vision for players and bots alike.

Bots lob frags at enemies hiding behind cover and pop smoke when they're losing a fight.

## Heals

| Item | Effect | Time |
| --- | --- | --- |
| Bandage | +15 health, up to 75 | 1.4 s |
| Med Kit | Full health | 5 s |
| Small Shield | +25 shield, up to 50 | 1.2 s |
| Shield Potion | +50 shield, up to 100 | 3.5 s |

A ring shows progress while you use an item. You move at about half speed while healing, and shooting cancels it. Shields soak up bullet damage before health does, but the storm goes straight to health. Caps scale with your character: a Med Kit fills a Scout to 90, and a Shield Potion fills a Tank to 120. Medics use every heal 20% faster.

### Self Revive Kit

A super rare Legendary item (`SELF_REVIVE` in `config.js`), with its own gold injector icon and a heartbeat pickup sound. It drops from Epic chests (30%), Ultimate Supply Drops (always) and, rarely, high loot floor spots (3% each); the chances are in `LOOT_TABLE.selfRevive`. You carry one at most, and it goes into your loot box if you're eliminated.

- Carrying one, dropping to 0 health knocks you down instead of eliminating you, in every mode (Solo too, and even as the last one standing on your team).
- After 3 seconds a prompt appears: hold **E** for 5 seconds to get back up with 30 health. The kit is used up. Medics are 20% faster at this too.
- Taking any damage restarts the 5 seconds, so crawl to cover first. A ring over you shows the progress to everyone.
- Bots value it highly, pick it up from the floor and loot boxes, and use it once the enemy that knocked them is no longer right next to them.
- The dev panel has a spawn button for it in the Heals and Shields tab.

## Characters

Pick a character in the lobby (single player) or in the multiplayer lobby. There are twelve. Every value (traits, abilities, prices and levels) lives in `config.js`: `CHARACTERS` and `CHARACTER_ABILITIES`.

**Starter characters** have their own look, one strength and one small weakness, kept to about 10-20% so none dominates:

| Character | Level | Price | Strength | Weakness |
| --- | --- | --- | --- | --- |
| Scout | - | Free | Moves 12% faster | 10% less max health (90) |
| Tank | - | Free | Shield holds 20% more (120) | Moves 8% slower |
| Medic | 3 | 900 coins | Heals and revives 20% faster | 10% less gun damage |
| Engineer | 5 | 900 coins | Opens Ultimate Drops 25% faster, reaches chests and loot boxes from 20% farther, sees chest rarity tags 50% farther away | Reloads 12% slower |
| Marksman | 7 | 1200 coins | 15% tighter spread and a 12% wider view with snipers and rifles | 15% more spread with SMGs and shotguns |
| Brawler | 8 | 1200 coins | Melee hits 20% harder, shotguns reload 15% faster | Gun range 10% shorter |

**Premium characters** are stronger: a real ability, a small bonus stat on top, and a smaller weakness or none. The higher the level they need, the stronger they are:

| Character | Level | Price | Ability | Bonus | Weakness |
| --- | --- | --- | --- | --- | --- |
| Ghost | 10 | 2,500 | Standing still for 2 s (not moving, shooting, healing, reloading or being hit) fades you over 0.6 s: enemies see you at 30% opacity, and bots only spot you within 45% of their sight range | Moves 4% faster | 5% less max health (95) |
| Trapper | 15 | 3,000 | Your footsteps are silent to everyone else (no sound, no screen-edge marker), and enemy footsteps show on your screen edge from 70% farther (1,105 px instead of 650) | Heals 10% faster | Reloads 5% slower |
| Demolitionist | 20 | 3,500 | Grenades, rockets and every explosion you cause deal 20% more damage with a 20% bigger blast (the throw preview shows it); carries 2 extra grenades of each kind | +10 max health (110) | Moves 3% slower |
| Survivor | 25 | 4,000 | After 5 s without dealing or taking damage, regenerates 4 health a second up to full | +10 max shield (110) | None |
| Jumper | 30 | 5,000 | Glides 30% faster (so farther) and dives 40% faster in the drop; takes no storm damage for the first 5 s outside the zone, back after 8 s inside | Moves 5% faster | None |
| Commander | 40 | 6,500 | You and teammates within 500 px reload 20% faster and revive 30% faster; your pings last 75% longer (14 s) | +10 max health (110) | None |

None of them is untouchable: a faded Ghost is still drawn (faintly) and is back the moment it acts, the Survivor's regeneration stops in any fight, and the Jumper's storm grace runs out. A good player with a free character still wins fights. When an ability is active, a small chip left of your health bars says so (Faded, Regenerating, Storm grace, Commander boost).

**Fair Traits.** A switch on the main menu (single player) and in the multiplayer lobby settings (the host picks). When it's on, every character keeps its look, but every trait, ability and bonus is turned off, so the match is pure skill. In single player it's saved with your other settings; online it's part of the lobby's settings and applies to everyone, bots included.

- **Precision guns** are the rifle, burst rifle, sniper, crossbow and railgun; **close range guns** are the SMG, shotgun and double barrel (`CHARACTER_GROUPS`). Normal chests and loot boxes open instantly for everyone, so the Engineer's speed applies to the timed Ultimate Supply Drop, and its longer reach and rarity tags (shown over unopened chests within 320 px for everyone, 480 px for Engineers) help it loot faster.
- **Unlocking.** Scout and Tank are free. The others need a minimum player level, then are bought once with coins in the Characters section of the Shop, or with the Unlock button under the trait box in the lobby. Below the level, a character shows as a dark silhouette with "???", the level it needs, its price and a bar toward that level, and it can't be bought. Characters you can afford and have the level for glow gold with "Ready!". Reaching a level that unlocks one shows a popup with the character (and a toast if it happens mid-match).
- **Bots** pick characters that fit their personality (`BOT_CHARACTERS`): Rushers mostly Scout, Brawler or Demolitionist (sometimes a Jumper), Campers mostly Marksman, Ghost or Trapper, Looters mostly Engineer, Survivor or Medic (sometimes a Commander), with the odd Tank. Bots get every ability too.
- **Teams.** In Duos and Squads the team panel shows each teammate's character as a small portrait and its name. In the multiplayer lobby each player's character shows next to their name.
- **Online**, your character is sent with your looks when you join and again whenever you change it in the lobby. Like cosmetics, it is unlocked on your own device.

## High loot locations

Every map, including every freshly generated layout, has 2 or 3 high loot locations. Each is a walled compound with a gold hazard-striped border, flags on the corners, a big central keep with an emblem on its roof and several smaller buildings, crates and barrels inside. Gates in the walls line up with the roads that lead in. Their names fit the map:

| Map | High loot locations |
| --- | --- |
| Timber Trails | Timberwolf Fort, Ranger HQ, Sawmill Vault |
| Sunscorch Canyon | Fort Sundown, Gold Rush Bank, Canyon Outpost |
| Jingleberry Village | Santa's Vault, Candy Cane Keep, Present Depot |
| North Pole Workshop | Mega Toy Factory, Nice List Vault, Elf Command |
| Coconut Cove | Pirate Fortress, Smuggler's Bunker, Treasure Vault |
| Rustwater City | Federal Bank Vault, Fort Concrete, Robot Works |
| Magma Peak | Dragon Keep, Magma Vault, Lava Labs Bunker |
| Gumdrop Gulch | Candy Castle, Chocolate Vault, Gumball Factory |

- **The loot.** Each one always has 2-3 Epic chests and 3-4 Rare chests (no basic ones), 12-16 extra floor loot spots that roll from a better table (mostly Uncommon to Epic, with a small chance of Legendary), and a 25% chance of one guaranteed Legendary weapon on the floor. All of these numbers are in `HIGH_LOOT` and `LOOT_TABLE.highFloor` in `config.js`.
- **Finding them.** They are gold squares with an icon (crown for a vault, tower for a fort, star for a base, cog for a factory) on the minimap and full map. While you are on the flight, and while gliding, their outline, icon and name are painted big over the ground so you can plan your landing along the drop path. Walking in shows the name in a gold banner.
- **The risk.** More bots land there, especially Rushers: about half of Rushers, a quarter of Looters and one in ten Campers whose flight path passes near one drop in. They are kept well apart from each other and away from the map edge and shore.

## Solo, Duos and Squads

Pick the mode on the main menu. Every mode is offline, and your teammates are bots.

| Mode | Teams | Players |
| --- | --- | --- |
| Solo | Everyone for themselves | You and 30 bots |
| Duos | 16 pairs | You, 1 bot partner and 30 other bots |
| Squads | 8 squads of 4 | You, 3 bot teammates and 28 other bots |

- **Teammates.** Your teammates ride the flight with you, jump when you jump and glide down beside you. On the ground they stay loosely with you (they come back when they get more than about 380 px away), only loot near you, join any fight someone on the team is in, and call out enemies they spot with a ping and a message. Enemy teams land together and stick with their leader too.
- **No friendly fire.** Your bullets, explosions and Mythics never hurt your own team.
- **Knockdowns.** In a team, dropping to 0 health knocks you down instead of eliminating you, as long as a teammate is still standing. Downed players crawl at about a quarter of normal speed, can't shoot, heal or loot, and bleed out after 25 seconds (a red ring shows how long is left). Enemies can finish them off. The knock is shown in the kill feed.
- **Revives.** Stand next to a downed teammate and hold **E** for 4 seconds to get them back up with 30 health (Medics take 3.2). Bleeding out pauses completely while someone is reviving you, and picks up again only if they stop or get interrupted. A green progress ring and a "Being revived" label float over anyone being revived, for everyone to see. Your bot teammates come to revive you as soon as it's safe enough (or straight away if you're about to bleed out), and they revive each other. Downed bots crawl toward their team.
- **Reboots.** An eliminated teammate drops a **reboot card** where they fell. It floats there for 90 seconds, shown to their team (and on the minimap as a white card). Walk over it to pick it up, then take it to one of the six **Reboot Stations** (green circles with a cross on the minimap and full map, placed in the open near named locations) and hold **E** for 6 seconds. Everyone whose card you carry comes back next to the station with 100 health, no shield and just their melee weapon, and nothing can hurt them for 3 seconds. Getting hit while rebooting starts it over, and a progress ring over the station shows everyone what's happening. After each reboot a station recharges for 40 seconds (its ring fills up orange). When the storm reaches its fourth circle every station shuts down and all cards disappear, so reboots are only for the first part of the match. If whoever carries your card is eliminated, it drops where they fell. Your bot teammates pick up cards and reboot you (and each other) when no enemy is close. While you're out, the spectate panel tells you where your card is. Reboots work the same online.
- **Team wipes.** A team is out when no one on it is left standing: any downed members are eliminated at once. The last team with anyone left wins, and your placement is your team's placement (out of 16 or 8 teams).
- **Pings.** Press **Q** or the middle mouse button to ping the spot under your cursor. It snaps to an enemy (tracking them for 8 seconds) or to an item or chest nearby. Pings show in the world and on the minimap and full map, and your teammates head to any spot or item you ping. In team modes the melee weapon moves to **V**.
- **HUD.** Teammates have a green ring at their feet and their name over their heads, and enemy teams have their own coloured rings. A panel under the zone panel shows each teammate's health and shields (or DOWN with their bleed-out bar, or REVIVING), and teammates show on the minimap as green arrows (a red cross when they're down). A TEAMS counter sits next to ALIVE. When you're down, the screen goes red at the edges and shows your bleed-out and revive progress. After your team is out you spectate your teammates first.

## Boss Mode

Turn on **Boss Mode** on the main menu. The match is a normal battle royale, but at 1:30 a giant boss themed to the map wakes up somewhere inside the circle, far from you. The ground starts shaking 15 seconds before that.

| Map | Boss | Special attack |
| --- | --- | --- |
| Timber Trails | Elder Treant | Eruption |
| Sunscorch Canyon | Sand Colossus | Eruption |
| Jingleberry Village | Frostbite the Snowman | Blizzard |
| North Pole Workshop | Toy Robot Mk. IX | Laser sweep |
| Coconut Cove | Tiki Titan | Eruption |
| Rustwater City | MEGA-MECH | Laser sweep |
| Magma Peak | Lava Golem | Eruption |
| Gumdrop Gulch | Gingerbread Giant | Blizzard (gumdrops) |

- **Health and phases.** 6000 health. Below two thirds it becomes **Enraged** (20% faster, attacks 25% more often, and it starts using the charge and its special). Below one third it goes **Berserk** (40% faster, attacks almost twice as often, a bigger slam and more projectiles), with a red aura.
- **Attacks.** Every attack is shown on the ground in red before it hits. **Slam:** a shockwave around it that hurts and throws everyone back. **Barrage:** a fan of rocks at its target. **Charge:** a dash in a straight line that runs over anyone in the way. **Blizzard:** a ring of snowballs in every direction that slows whoever they hit. **Eruption:** blasts under everyone nearby that leave burning pools for 4 seconds. **Laser sweep:** a beam that sweeps across an arc in front of it and stops at walls.
- **Who it fights.** It goes after whoever is closest (within 650 px), or whoever just shot it, players and bots alike. It walks over walls and fences, smashes crates and other breakables, and shoves people out of its way. Barrels it smashes don't hurt it. It never leaves the map, and the storm doesn't hurt it. Bots shoot it when it's closer than any other enemy. Bots do half damage to the boss and take 65% less from it, so it doesn't wipe out the lobby. In bots-only test matches it took 3-4 minutes to bring down, eliminated about 5 bots along the way, and the match still lasted 5:15-5:32.
- **The reward.** Whoever lands the final hit gets a random Mythic straight into their hands, plus a pile of heals, shields and a good gun where it fell. This Mythic doesn't count toward the match's Mythic limit, and the kill feed announces it.
- **Warnings.** The boss is a pulsing skull on the minimap and full map at all times. When it comes within about 1100 px, you get a warning, your screen edges pulse red and its minimap marker gets a red ring. A big health bar with its name, phase and distance shows at the top of the screen while you're within 1500 px or just after you hit it.

## Supply drops

About 100 seconds into a match, and every minute or so after that, a supply crate parachutes down inside the safe zone. An extra crate also lands right after each of the first three storm shrinks, so the middle of the match always has something worth fighting over. Thick red smoke marks where it lands, and a blinking icon shows it on the minimap and full map. Supply crates always hold Epic or Legendary gear and extra heals, so bots go for them too.

## Doors and buildings

- **Doors:** every building has two doors, and about three in four start closed. Press **E** near one to open or close it (it creaks open and thuds shut). A closed door blocks movement, bullets, grenades' line of fire and line of sight for everyone, bots included. Doors are wooden and break after about 150 damage, so you can shoot or blow one down. A door won't close on someone standing in the doorway. Bots open doors as they walk through them.
- **Windows:** each wall gets a window or two away from the door. When the roof is on, dark shapes slide along the glass as people move around inside, so you can tell a building is occupied before you go in.
- **Roof edge:** the roof shows every door: wood with a gold handle when it's shut, a dark gap when it's open or broken.
- **Going in:** the roof starts fading as soon as you step into an open doorway and disappears in about a tenth of a second. Bots inside, or bots chasing you, need at least half a second to react after you enter, so you get a fair look at the room first.
- **Explosions** that go off behind a wall or a closed door do only about a third of their damage.

## Sound markers

Arrows on an oval near the edge of the screen point toward sounds from enemies you can't see: someone behind a roof, in a bush, off screen or in the dark. White arrows are footsteps (up to about 65 m), tan are doors (90 m), orange are gunshots (240 m) and red are explosions. Bigger, brighter arrows mean closer. Enemies in plain view don't get a marker.

## Match modifiers

About three matches in five roll one modifier. It's announced right after the map banner and stays on the HUD next to your kill counter.

| Modifier | What changes |
| --- | --- |
| Night | Everything is dark except a glow around you and your flashlight beam. Other players carry flashlights too, and muzzle flashes, explosions, lava and supply drops light things up. Bots only see half as far. |
| Sniper Showdown | Snipers are about six times as common (crossbows, rifles and burst rifles a little more too), the camera pulls back and bots see 30% further. |
| Double Loot | Every chest drops twice its loot and every floor loot spot has twice as much. |
| Low Gravity | Grenades fly 60% further, hang in the air, bounce higher and have slightly longer fuses. |
| Fast Storm | The storm waits less and closes about 60% faster. |
| Supply Drop Frenzy | The first supply drop arrives at 45 seconds and up to 14 fall, about every 25-35 seconds. |

## Match events

80-105 seconds after the drop, and then every 70-95 seconds (while more than three players are alive), one of these happens:

- **Hot zone:** an Epic chest lands at a named place inside the next circle. It's marked with a pulsing orange ring on the minimap and full map, and bots go for it too.
- **Bounty:** the bot with the most kills gets a bounty worth 100 coins plus 25 per kill. A red target floats over them, and their position pings on your map every few seconds. Take them out within two minutes to claim it.
- **Storm surge:** the storm stops waiting and starts closing within 12 seconds, and for 25 seconds it hits twice as hard.

Active events show in the panel on the left, with the distance to a hot zone and the time left on a surge.

## Kill streaks

- **3 kills:** a radar ping. Red arrows with distances point to every enemy within about 180 m for 6 seconds.
- **5 kills:** a 9-second radar ping and +50 shield.
- **8 kills:** a 12-second radar ping and a full shield.

## Match quests

Each match offers two small quests from a pool, shown with progress bars under the kill feed. Examples: open a chest in a named location, land at a named location, get a kill with a grenade, get a kill from over 30 m away, open 3 chests, deal 300 damage, use 3 heals or open a supply drop. Each is worth 40-80 coins. Quest and bounty coins are saved the moment you earn them and are added to the coins on the results screen.

## Hiding

- **Buildings:** the roof hides whoever is inside from everyone outside, apart from the shapes in the windows. Each building has at least one chest or present plus some floor loot.
- **Bushes:** step into a bush and you turn see-through to yourself, while bots can't see you unless they're right next to you. Shooting gives your position away for a moment.

## Skins

There are eight colours. Three are available from the start, and the rest unlock as you play: Sky (play 3 matches), Ruby (10 total kills), Candy Cane (5 kills in one match), Frostbite (win a match) and Golden (win 3 matches). Locked skins show their requirement and your progress in the lobby. Five more colours (Tangerine, Midnight, Lime, Ember and Galaxy) come from the Shop or the Battle Pass. Unlocks and best stats are saved in `localStorage`.

## Player models

Players and bots share one detailed cartoon model, drawn in `characterModels.js`, dressed as one of twelve characters (`characters.js`):

- **Scout:** a long scarf whose two tails stream out behind while running, goggles pushed up on the head, a spiky tuft of hair and teal sneakers.
- **Tank:** a steel helmet with a centre ridge and brim, huge slabs of armour on both shoulders, dark gauntlets and boots.
- **Medic:** a white cap with a red cross, a white coat collar and strap, light blue gloves, a med bag at the hip and a big cross-shaped field pack.
- **Engineer:** a wide-brimmed yellow hard hat with a head lamp, a tool belt, a huge wrench slung across the back and orange work gloves.
- **Marksman:** a pointed hood, a leafy cape that narrows to one long point, a red-ringed scope eyepiece and dark green gloves.
- **Brawler:** a tall spiky orange mohawk, boxing gloves slung over the shoulders, a tank top, a plaster on the cheek and big striped hand wraps.
- **Ghost:** a deep rounded hood with a violet rim, a tattered cloak torn into long and short tatters, and a pale stitched cloth mask over the lower face.
- **Trapper:** a fur hat with fluffy trim and ear flaps, a twisted rope bandolier, a long ringed tail, a coil of rope and a steel trap at the hip.
- **Demolitionist:** big red ear defenders on a headband, a grenade bandolier, soot smudges and a bundle of dynamite on the back with a sparking fuse.
- **Survivor:** messy hair with a stained bandage tied round the head, its ends fluttering behind, a patched collar, a wide bedroll across the back and a canteen.
- **Jumper:** a leather aviator cap with ear flaps, a white stripe and a gold wing badge, a blue jumpsuit and wingsuit flaps that ripple while running.
- **Commander:** a peaked officer's cap with a gold star, gold epaulettes, a red sash and a red swallowtail cape with gold trim.


- **Lighting** (`characterFx.js`): every part has a base, a shadow that leans purple and a highlight that leans warm yellow, with hard edges, lit from the map's sun. A thin bright rim on the sunny side is tinted by the map (`CHAR_RIM`: orange on the volcano, blue in the snow), and lava, blasts and lamps add their own coloured edge.
- **Outlines** are heaviest around the outside of the figure and thinner inside it. Each character can be told apart as a solid black shape.
- **Shadows:** a soft dark pool right under the feet, separate from the shadow the sun casts.
- **The face** looks where you aim, eyes first. Eyes blink at random. Expressions: hurt, knocked down (dizzy), healing, low health, a grin after a kill, and laughing on the victory screen.
- **The hands** hold every weapon properly: two hands on rifles, shotguns, SMGs and snipers, one hand on pistols and revolvers (the free hand swings as you walk), a raised pose and a sweeping swoosh for melee, and the string hand pulls back as a bow draws.
- **Animations:** a bob and a squash with each step, a lean into your movement, recoil that kicks the gun and hands back, a reload where the gun tips up while the other hand swaps the magazine, a flinch with a white hit flash, a healing pose holding the item, and gentle breathing when standing still.
- **Springs:** the body squashes on landing, on hits and when setting off at a run, and stretches at speed. Hats, hair, backpacks, scarves and capes lag behind and swing. Melee swings wind up, overshoot and settle; grenades wind up while you hold them and the arm follows through. All the numbers are in `CHAR_FX`.
- **Hit stop:** a hit of `CONFIG.bigHit` damage or more holds both characters still for a few frames. It is only a look: the match itself never pauses.
- **Elimination:** the body pops with a flash, spins up with X eyes and dizzy stars while the hat flies off, then vanishes in a puff just as the loot box lands.
- **Cosmetics** layer in order on every character: the character's back gear (scarf, cape), then any backpack, the held weapon, the body (in your skin colour), the outfit, the default headwear, the face, face gear, then any hat (which replaces the default headwear) set back on the head so the eyes always show, then shoulder and hip gear. Gliding riders show their skin, outfit and hat or headwear too.
- **Bots look varied:** most get a random skin, and many get a random hat, backpack and glider, on top of the character their personality picked. Rushers still get angry brows and a grin, and Campers heavy-lidded eyes.

The parts that don't change are drawn once and reused: one picture per body, and 18 facing directions for headwear, capes and shoulder gear, baked a little each frame during the drop. In testing a fight with 10 characters on screen costs about 2 ms a frame, and all 31 at once about 5.5 ms.

## Weapon merging

Open the inventory (Tab) and look for two of the same weapon at the same rarity. A pulsing **Merge** button appears on the first one. Click it, and the two cards glow and squash together with a sound. Then a single weapon one rarity higher pops out. For example, two Rare SMGs become one Epic SMG. Any ammo left in the two magazines goes back into your ammo pouch. Two Legendaries of a gun that has a Mythic tier can become a Mythic, but only while the match is under its Mythic limit (see Mythic weapons). Bots merge their own weapons automatically.

## Bot types

Each bot gets one of three personalities, and a character to match (see Characters):

- **Rusher** (angry brows and a grin, usually a Scout, Brawler or Demolitionist): charges anyone it sees, fights up close and hunts down nearby players.
- **Looter** (usually an Engineer or Survivor): goes after chests and loot from far away. It runs from fights until it has decent gear.
- **Camper** (heavy-lidded eyes, usually a Marksman, Ghost or Trapper): holds buildings and cover, prefers snipers and rifles, and fights from long range.

All bots loot, heal when hurt, move with the zone, take cover, fight each other and react when they're shot. Their aim is deliberately imperfect. To compare guns, bots estimate the damage each one can deal over a few seconds from a full magazine (reloads included, and only some of a shotgun's pellets landing), plus its rarity. They never swap a Mythic away for an ordinary gun.

No two bots play quite the same, even with the same personality. Each one gets its own aim accuracy, reaction time, turn speed, how far it looks for loot, how aggressive it is (how far it will hunt, how soon it runs) and its own favourite weapons, so fights are harder to predict.

**Getting around:** bots plan routes with A* pathfinding over the map's walk grid, so they go around walls and through doorways instead of walking into them, and they open closed doors on the way. They walk straight when the way is clear and only plan a path when it isn't. If a bot barely moves for about a second while trying to, it sidesteps and plans a new path; if it's still stuck after that, it gives up on that goal (and stays away from that loot for 20 seconds) and picks another.

**The storm:** each bot works out when the storm's edge will actually reach it and how long the walk to the next circle will take (with extra for going around buildings), and leaves with 8-16 seconds to spare. Campers cut it closer, with 3-6 seconds. In test matches with 30 bots, almost no bots die to the storm.

**Doorways:** after the first minute, a bot inside a building sometimes holds a spot just inside a door, facing it, for 8-16 seconds. Campers do it far more often. It gives up the spot as soon as anything else (a fight, the storm) comes up, and waits at least 35 seconds before holding another. 

### Difficulty

Pick the bot difficulty on the main menu; a short description of each shows under the buttons. Difficulty changes how bots fight *you and your teammates*: how fast they react, how well they aim and lead you, how far they spot you, how hard they hit, how keen they are to fight you, and how much they use grenades, healing, cover and doors against you. Against each other (and the boss) every bot fights at Normal skill, so matches last about as long at every difficulty: in bots-only tests, Easy 5:34, Normal 5:12-5:36, Hard 5:32 and Insane 5:14.

In a scripted test (a bot with a Rare assault rifle against you strafing in the open at about 380 px), the bot hit 20% of its shots on Easy for 4 damage a second, 67% on Normal for 33/s, 82% on Hard for 70/s and 83% on Insane for 86/s. Only Hard and Insane bots charged in when you were down to 40 health.

| | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- |
| Reaction time | 1.15 s | 0.5 s | 0.22 s | 0.12 s |
| Aim wobble | Very shaky (0.3) | 0.11 | 0.045 | 0.022 |
| Leads moving targets | Never | Partly | Almost fully | Fully |
| Damage they deal to you | x0.6 | x0.85 | x1.0 | x1.15 |
| Sight range | 560 px | 760 px | 900 px | 1000 px |
| Aggression | Mostly leave you alone | Normal | Hunt you further | Hunt you much further |
| Grenades and smoke | Rarely | Sometimes | Often | Very often |
| Heal mid fight | Rarely | Half the time | Always | Always |
| Cover and doors | No | No | Back off behind cover to heal or reload, and shut doors on you | Same, faster |
| Push weakened enemies | No | No | Charge anyone below 80 health and shields | Same |
| Strafing | Slow | Normal | Faster | Fastest |

On Hard and Insane, bots throw frags at anyone healing out in the open, use smoke when they're hurt, and pull a door shut between you and them while they heal.

## Maps

There is no map select. Every match picks one of the eight themes at random (never the one you just played) and generates a new layout from a random seed, so towns, roads, forests, buildings and landmarks land somewhere different every time. Each map is 8000 by 8000 pixels with twelve named locations. They're spread evenly on a jittered grid, joined by roads, and separated by open fields and forests.

The generator keeps everything playable. Props never go on roads, in doorways, inside buildings or in water and lava. After building the map it runs a flood fill over a walkability grid and removes props until every open pocket joins the main area. Chests, loot and landing spots are snapped onto walkable ground, and never into lava.

| Map | Theme | Vehicle | Melee | Special | What's there |
| --- | --- | --- | --- | --- | --- |
| Timber Trails | Forest | Hot air balloon | Hatchet | Hive Launcher | Big round trees, flowers, dirt paths and log cabins |
| Sunscorch Canyon | Desert | Flying bus | Shovel | Scorpion Stinger | Cacti, red rocks, dunes and adobe buildings |
| Jingleberry Village | Christmas | Santa's sleigh | Candy cane | Snowball Launcher | Snowy pines, snowmen, ice patches, blinking roof lights and presents instead of chests |
| North Pole Workshop | Christmas | Santa's sleigh | Toy mallet | Gift Launcher | Metal floors, conveyor belts carrying presents, gift piles that drop loot and toy factories |
| Coconut Cove | Tropical Island | Seaplane | Paddle | Hive Launcher | Sandy beaches, palm trees, thatched huts, a sea around the edge, lagoons, a wooden dock with a rare chest at the end and a lighthouse with a sweeping beam |
| Rustwater City | Abandoned City | Helicopter | Crowbar | None | Wide streets with lane markings, tall flat-roofed buildings with AC units, wrecked cars to hide behind (they break if you shoot them enough) and a subway entrance with a rare chest |
| Magma Peak | Volcano | Airship | Pickaxe | Scorpion Stinger | Dark rock, glowing cracks, charred trees, falling ash and pools of lava |
| Gumdrop Gulch | Christmas (third map) | Gingerbread train | Rolling pin | Snowball Launcher | Gingerbread houses with icing roofs, frosting roads with sprinkles, lollipop trees, gumdrop bushes and candy jar chests |

**Hazards.** Shallow water on Coconut Cove slows you to about half speed and splashes as you wade. Lava on Magma Peak burns 5 health every half second and goes straight past shields, like the storm. Bots avoid lava.

**Ambient effects.** The snowy maps have gently falling snow and an icy blizzard storm instead of a red one. Coconut Cove has drifting petals, Rustwater City blowing dust, and Magma Peak falling ash and embers.

Every map uses the same chest tiers (basic, rare and epic), supply drops and the Ultimate Supply Drop. Each one opens its own themed loot box: a cooler on the island, a briefcase in the city, an obsidian chest on the volcano and a cookie tin in Gumdrop Gulch.

The map is destructible. Crates, wooden walls, fences, trees, cacti, snowmen, cars and gift piles break apart in a burst of particles, and crates and gift piles can drop loot. Red barrels explode and damage everything nearby, including other barrels. Bushes and roofs hide whoever is inside them.

## Progression

Everything here is offline and saved in your browser's `localStorage`. Nothing is sent anywhere.

- **XP and levels.** Every match earns XP for your placement, eliminations, damage dealt, time survived and chests opened (rarer chests and supply drops are worth more), plus a big bonus for a win. The results screen counts each part up one at a time and fills your XP bar. Each level needs a little more XP than the last.
- **Coins.** You earn coins for every match, for kills, for finishing in the top 10, top 3 or first, for every level-up, and for challenges. Your level and coins show at the top of the main menu.
- **Shop.** The ten paid characters (always for sale once you reach their level, bought once), four daily cosmetic picks that change at midnight (local time), plus three items that are always for sale. Buy with coins, then pick or equip straight from the Shop, or later in the lobby and Locker.
- **Locker.** Equip skins (colours), hats, backpacks, glider skins, melee skins and your emote. The preview shows the whole outfit, and locked items say how to get them. Everything is drawn in the same thick-outlined cartoon style as the rest of the game.
- **Emotes.** Press **B** to play your equipped emote: your character bounces, spins or wiggles and a speech bubble pops up (wave, laugh, heart, dance, cool shades, GG and confetti). Bots sometimes emote after a kill too.
- **Challenges.** Three daily challenges (new each day) and three weekly challenges (new each Monday), such as "Eliminate 6 players", "Open 3 Rare chests" or "Play on 4 different maps". Each shows a progress bar and pays out coins and XP the moment you finish it, with a toast in game. The Challenges button shows a dot when one is done.
- **Battle Pass.** 30 tiers, one per level. Tiers hold coins, skins, hats, backpacks, gliders, melee skins and emotes, ending with the Royal Crown at tier 30. Rewards go into your Locker as soon as you reach the level. The track scrolls sideways and jumps to your current tier.
- **Stats.** Games played, wins, win rate, kills, K/D, best placement, most kills and damage, total damage, top 10 finishes, chests opened, time played, challenges done and your favourite weapon (the one with the most kills).
- **Reset Progress.** In Settings. It asks first, then clears your level, XP, coins, cosmetics, challenges, Battle Pass and stats. Volume, graphics and difficulty settings stay.

## Settings

All settings are saved in `localStorage` (`zoneOut.settings`) as you change them.

| Setting | What it does |
| --- | --- |
| Master volume | Everything |
| Effects volume | Guns, explosions, footsteps, impacts and pickups |
| Background volume | Map background, storm, gliding wind and drop vehicles. Starts at 25% |
| Music volume | The menu music |
| UI volume | Button clicks and hovers, level-ups, coins and challenge chimes |
| Graphics quality | **High** adds soft lighting, glows (muzzle flashes, lava, explosions, Mythic and Legendary loot), per-map colour grading, footprints in snow and sand, longer-lasting smoke and shell casings. **Low** turns those off and draws at standard resolution (not the extra-sharp resolution of high-DPI screens). **Auto** (the default) watches the frame rate: when the game averages under 45 frames a second it steps down (first to standard resolution, then no post effects, then fewer effects, then 80% and 65% resolution), and after about 8 seconds at 57 or more it tries one step back up. It remembers the level for next time, and Settings shows which one it is on. The vignette, tracers, sparks and all gameplay stay the same at every level. Weapon and item icons are drawn once and reused, which helps weak graphics chips most |
| Effects | One switch each for **Detailed ground** (noise terrain with patches and small details), **Lighting** (a light layer that lamps, lava, windows, shots and explosions cut through), **Soft shadows** (one sun direction per map), **Moving water** (ripples, foam, shimmer), **Weather and fog**, and **Color and bloom** (WebGL colour grading, glow, vignette and a short colour split on a big hit; if WebGL is missing the plain canvas is used). They run at High. Low keeps only the ground. Hidden players never cast a shadow, and fog is drawn under everyone, so no effect hides or gives away a player |
| Show FPS | Frame counter in the corner |

## Audio

The main guns, explosions, punches, swings, most reloads, coins and ammo pickups are real recordings. Every other sound, and all the music, is generated in code with the Web Audio API. The recordings are packed into `js/recordedSounds.js`, so the game still works straight from `file://`.

**Credits:**

- Gunshots: [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library), released under CC0 (free for any use, no credit required). Pistol: Walther PPQ. Revolver: Smith & Wesson 642. SMG: Carl Gustav M45. Assault rifle: AK-47. Burst rifle: AR-15. Shotgun: Winchester Model 12 and Mossberg 190, pitched down and layered. Double barrel: Mossberg 190. Sniper: a .50 cal style shot built from a Mosin Nagant and a Tikka T3, pitched down and layered with a deep boom from the combat pack below. Minigun: PPSh. Each shot was trimmed, levelled with a clean limiter and saved as MP3 in `assets/audio`.
- Explosions: slowed-down shotgun and rifle shots from the library above, with a low boom from Kenney's [Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds). Melee hits: Kenney's [Impact Sounds](https://kenney.nl/assets/impact-sounds), from the [150 Combat Sound Effects](https://opengameart.org/node/195932) collection by Untamed Pixels. CC0.
- Melee swings, grenade bounce, coins and ammo pickup: [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) by artisticdude. CC0.
- Reloads: [Gun reload sounds](https://opengameart.org/content/gun-reload-sounds) by SpringySpringo and [Equipment Clicks III](https://opengameart.org/content/equipment-clicks-iii). CC0.
- All other effects, ambience and music are original, procedurally synthesised in `js/audio.js` and `js/audioStudio.js` for this game.

If a recording can't be decoded, the game uses its own coded version of that sound.

How it works:

- **Upgraded sounds.** `js/audioStudio.js` holds fuller versions of the main guns, explosions, reloads, melee, chests, pickups, shields, warnings, UI clicks, the victory sting and the menu theme. It adds real blast pulses, natural echoes, warm saturation and stereo music. Every upgraded sound keeps its older recipe from `js/audio.js` as a fallback; add a name to `CLASSIC_SOUNDS` to switch back to it.
- **Layered synthesis.** Each sound is a recipe of layers (a filtered noise burst for the crack, a low pitched-down thump for weight, a short tone or ring for character and a noise tail for the room or echo) rendered once into an audio buffer with an `OfflineAudioContext` when audio first unlocks. Most sounds get several slightly different variants.
- **Distinct guns.** Pistol, revolver, SMG, burst rifle, assault rifle, shotgun (with a pump), double barrel, sniper (with a bolt and a long echo), minigun (spin-up, firing loop and spin-down), bow and crossbow (string release), rocket launcher (launch whoosh plus a deep explosion) and each Mythic weapon all have their own sound. Mythic weapons add a shimmering layer. Every shot gets a small random change in pitch and volume, so rapid fire never sounds robotic.
- **Reloads.** Each weapon type plays its own steps at the right moments of the reload: magazine out and in plus a slide or bolt, shells loaded one at a time and a pump, the double barrel breaking open and closing, the revolver cylinder, arrows being nocked, the crossbow crank and the rocket being loaded. An empty click plays when you're out of ammo, and switching weapons or to melee has its own sound.
- **Spatial audio.** Other players' sounds get quieter with distance, pan left or right by where they are on screen and pass through a low-pass filter that closes as they get further away, so far-off fights sound muffled but can still be heard across the map. Explosions carry furthest.
- **World sounds.** Footsteps change with the surface (grass, sand, snow, metal, wood, stone and shallow water). Bullet impacts sound different on wood, stone, metal, snow, plants and players. Also: explosions with a deep boom, chests by rarity, loot boxes, pickups by rarity (Legendary and Mythic play a special fanfare), healing and shield use, shield break, the storm warning and a storm drone while you're outside the zone, each flight vehicle, gliding wind, and UI clicks and hovers.
- **Ambience and music.** Each map has a quiet 24-second stereo background with no steady hiss or hum: soft gusts with a few birds in the forest, low wind in the desert, a far-off church bell in the village, muffled hammering in the workshop, slow waves on the island, cars passing a few streets away in the city, a low rumble with embers on the volcano, and a faint music box in Gumdrop Gulch. The `gain` of each one in `js/audioStudio.js` sets how loud it is. The menu has a 16-bar looping theme, and a tense track fades in when five or fewer players are left (`ENDGAME_MUSIC` in `js/audio.js`).
- **Mixing.** One audio manager plays everything through a pool of reusable voices with per-sound limits (the oldest copy of a sound is replaced first), so lots of sounds at once never lag. Effects, music and UI each have their own bus and volume, followed by a compressor and a limiter on the master output to prevent clipping.

## How the code works

The scripts load in order from `index.html` and share globals. There are no modules, so the game works from `file://`.

| File | What it does |
| --- | --- |
| `config.js` | All tuning: weapons, rarities, ammo, heals, storm phases, bot types, difficulties and map themes |
| `util.js` | Math helpers, a seeded random generator, collision helpers, a spatial grid and drawing helpers |
| `input.js` | Keyboard and mouse state, including "pressed this frame" checks |
| `camera.js` | Smooth follow camera with a slight lead toward the mouse, eased zoom (sniper, flight, glide), smooth screen shake and recoil kick |
| `audio.js` | The audio manager: layered synthesis recipes for every sound, offline rendering, the voice pool, effects/music/background/UI buses with a compressor and limiter, spatial falloff, panning and distance muffling, reload cues, and the director that runs ambience, music, storm, wind and vehicle loops |
| `particles.js` | Particles, flickering muzzle flashes, fading tracers, surface-matched impact sparks and dust, bouncing shell casings, lingering explosion smoke, footprints, soft lights, death animations, melee slashes, shock rings, damage numbers and the ambient effects (snow, ash, petals, dust) |
| `weaponModels.js` | One drawing function per weapon, melee weapon and grenade, plus their animations, muzzle and hand positions and icon fitting |
| `map.js` | Seeded map generation (locations, roads, buildings with doors and windows, forests, props, water and lava, the dock, lighthouse, subway and cars, and the walled high loot compounds with their keeps, gates and loot), the reachability flood fill, drawing (including door leaves, roof door markers and window silhouettes), collision and line-of-sight checks and breakable obstacles |
| `nav.js` | Exact segment tests against obstacles (used by bullets and line of sight) and the A* pathfinder bots use on the walk grid |
| `doors.js` | Opening and closing doors, the swing animation, and bots opening doors in their way |
| `items.js` | Loot rolls, ground items with labels and beams, chests, supply drops and every item icon |
| `weapons.js` | Weapon stats per rarity, firing (bursts, bow draw, projectiles), bullet travel, melee hits, grenades, smoke and bee clouds, and chain-reaction explosions |
| `inventory.js` | Melee weapon, gun slots, throwable stack, ammo, heals, merging and choosing the best heal |
| `player.js` | The `Character` class shared by the player and bots (smooth acceleration, wall sliding, animation state), and the player's controls |
| `characterFx.js` | How characters are lit and how they move: cel shading, baked layers, rim light, contact shadow, springs, moods and hit stop (browser only) |
| `characterModels.js` | Every character drawing: the shaded body, face and eyes, hands holding each weapon, walk, recoil, reload, hurt and heal poses, cosmetics layering, health and reload bars, the elimination animation and random bot looks |
| `drop.js` | The flight vehicles (one per map), jumping, gliding, landing and the bots' spread-out landing plan |
| `bot.js` | Bot AI: sensing, goal choice, steering around obstacles, aiming and shooting |
| `zone.js` | The storm's phases and circles |
| `ui.js` | The in-game HUD on the canvas, built on one set of design tokens: minimap and full map, zone panel, drop HUD with the altitude meter, eased health and shield bars, animated hotbar, pickup popups, elimination banner, icon kill feed, crosshair, colour grading, vignette and dive speed lines |
| `cosmetics.js` | The cosmetics catalogue (hats, backpacks, gliders, melee skins, emotes) and the code that draws each one, plus emote animations and bubbles |
| `progression.js` | The saved profile: XP and levels, coins, the Shop rotation, challenges, the 30-tier Battle Pass, stats and match rewards |
| `menus.js` | HTML screens: the main lobby with its character stage, Characters, Armory, loading, how to play, settings, pause, inventory, results with the XP breakdown, Locker, Shop, Challenges, Battle Pass and Stats, plus the UI scaling |
| `mythics.js` | The Mythic weapons: the per-match limit, pickup announcements and map markers, the held aura, firing screen effects, every Mythic kill effect, and the Frost Nova, Gravity Gun wells, Meteor Marker beacons and meteors, Ricochet discs, attack drones and Shrink Ray |
| `characters.js` | The twelve playable characters: trait lookups (`trait`, `maxHealthOf`, `maxShieldOf`...), Fair Traits, the premium abilities (`updateAbilities`), bot character picks, and each character's outfit and gear drawn in layers |
| `squads.js` | Solo, Duos and Squads: teams, no friendly fire, knockdowns, bleeding out and revives, team wipes and placement, bot teammates (following, looting near you, reviving, callouts), pings, team rings and labels, the teammate panel and the downed screen |
| `reboot.js` | Reboots in Duos and Squads: reboot cards, Reboot Stations (placement, recharge, shutting down with the storm), bringing players back, bots fetching cards and rebooting, and the station, card, map and HUD drawing |
| `boss.js` | Boss Mode: the themed bosses, their brain, phases and six attacks, hits from bullets, explosions, melee and the railgun, the Mythic reward, and the boss's drawing, minimap marker, warning glow and health bar |
| `matchEvents.js` | Match modifiers (including the Night lighting), mid-match events, kill streaks, match quests, the sound markers and their HUD pieces |
| `game.js` | The `Game` class: loading, match setup, the delta-time main loop, spectating, damage, eliminations and saving stats and unlocks |
| `netcode.js` | Online play: packs the server's match into small update messages and unpacks them in the browser (loaded by both) |
| `dev.js` | The dev cheats and the password hashing, shared by single player and the server |
| `devPanel.js` | The hidden dev controls dot, password box and panel (browser only) |
| `graphics.js` | The graphics layer on top of the canvas: noise ground, sun shadows, light map, water, weather and fog, and the WebGL post pass, with one theme table per map (browser only). It only draws: it never changes the match or uses the map's random numbers |
| `online.js` | Online play in the browser: the Multiplayer menu and lobby, the connection, prediction, interpolation, events and the dev panel |
| `Host Zone Out.bat` | Double-click to host from your Windows PC with a public link (runs `server/host-windows.ps1`) |
| `deploy/oracle-setup.sh` | Sets up or updates the server on an Oracle Cloud Ubuntu machine |
| `server/` | The multiplayer server: `server.js` (web server, lobbies, matches), `ws.js` (WebSockets), `sandbox.js` and `world.js` (run the game's own code headless), `devhash.js` (makes a new single player dev password hash) |

A few details:

- **Performance:** every static obstacle goes into a spatial grid with 200 px cells. Ground items and characters are rebuilt into hash buckets every frame, so pickups, bot vision and bot target searches only check nearby cells. Only what's near the camera gets drawn, and particles off screen are skipped. The ground is a pre-rendered tile used as a pattern, item glows and beams are cached sprites, and the minimap is rendered once per map. A full map generates in about 50 ms.
- **Bots:** each bot re-plans every 0.2-0.3 seconds, choosing a goal from zone, fight, cover, flee, heal, loot, hunt, rotate, ultimate, ambush, camp or wander, plus revive, regroup and ping in Duos and Squads. It walks straight when the walk grid says the line is clear, otherwise it follows an A* path (8 directions, no corner cutting, smoothed by skipping waypoints it can walk straight to). At most five paths are planned per frame across all bots, and each search stops after 9,000 cells and heads for the closest point it reached. Short "probe" checks still steer around props.
- **Bullets and sight:** every bullet step, and every line-of-sight check, is an exact segment test against the obstacles in the grid cells the line crosses, so nothing can slip through a thin wall or a closed door. A gun pressed against a wall or door fires from the body instead of the muzzle.
- **Explosions:** explosions are queued and handled at the start of the next frame, which makes barrel chain reactions look natural.
- **Feel:** movement uses acceleration and friction, and collisions slide you along walls instead of stopping you dead. The crosshair spreads with weapon spread and movement, and turns into a reload ring while reloading. Hits show markers and play a sound. Breaking a shield flashes, the hotbar slot pops when selected, and eliminations show a "You eliminated" banner.
- **Look:** every object has a soft drop shadow. On High each map gets its own colour grade and lights glow (muzzle flashes, lava, explosions, Mythic and Legendary loot). Characters have stepping feet, lean into movement, flash white and get knocked back when hit, and squash and spin away when eliminated before their loot box bounces in. Rocks, trees and props vary in shade and detail, the ground is scattered with themed details (grass tufts, flowers, pebbles, twigs, snow lumps, rubble, embers, candy), and anything you hit wobbles before it breaks. Heavier guns shake the camera more, and the winning kill plays in slow motion.
- **Menus:** every screen uses the same tokens for colours, outlines, corner radius, spacing and font sizes (CSS variables in `style.css`, mirrored by `UI` in `ui.js` for the HUD). Buttons bounce on hover, squash when pressed, grey out when disabled and wiggle when you press one you can't use yet, with click sounds and a swish as screens slide in. Item cards in the Shop, Locker, Armory and Battle Pass use the same rarity colours for their borders and glows. Behind every menu a live bot match plays on a random map, darkened and slightly blurred, with the camera hopping to wherever the action is.
- **Fits any screen:** the menus are laid out for 1280x720 and the whole layer scales with the window (`--ui` in `style.css`, set by `applyUiScale` in `menus.js`), so they fit at 1280x720, 1366x768, 1920x1080 and at 125% browser zoom without the page scrolling. Every screen has a fixed header; long lists (Shop, Locker, Armory, Characters, Battle Pass, How to Play) scroll inside their own panel. Menu canvases draw at the scaled resolution so they stay sharp on big screens.
- **Armory:** every gun in the game with a large picture, its rarity range, stat bars for each rarity and a short role. Pick one and press **Show in Lobby** to have your character hold it on the main menu. It's only for show; everyone still lands with just a melee weapon.
- **Saving:** best stats (matches, wins, best placement, most kills, total kills, most damage, longest survival), the chosen skin and settings (including the mode, Boss Mode and difficulty) are saved in `localStorage` (`zoneOut.best`, `zoneOut.settings`). Progression lives in its own key, `zoneOut.profile`.
- **Play Again:** every new match bumps a match token, so a leftover timer from the previous match can never start or change the new one. The old match's banners, loot box, inventory, input state and screen shake are cleared before the new map is built.
