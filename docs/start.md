# Set up your vault

## 1. Create your vault on GitHub

You need a [GitHub account](https://github.com/signup), Git, the [GitHub CLI](https://cli.github.com) and [uv](https://docs.astral.sh/uv/). In a terminal, with your own [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones):

```sh
gh auth login
git clone https://github.com/hyruuk/hyvault.git
uv tool install ./hyvault/cli
hyvault init my-vault --timezone Europe/Paris --github
hyvault use my-vault
```

Your vault is now the folder `my-vault`, and a private repository of the same name on GitHub.

## 2. Basic use

### Connect an assistant

Any assistant that can read and write files in a Git repository will do. It reads your whole vault, so choose one you trust with your notes.

**On your computer**, open it in the folder of your vault. With Claude Code:

```sh
cd my-vault
mkdir -p .claude/skills && (cd .claude/skills && ln -sf ../../.hyvault/skills/* .)
claude
```

**In the cloud**, give it access to that one repository, to read and to write.

### Have the first conversation

Say:

> Read AGENTS.md, then let's have the first conversation.

In about ten minutes, it sorts what is on your mind into projects, tasks and ideas, and asks what it may do alone. Your answers are kept under **My rules**, in `AGENTS.md`, where you can change them.

### Every day

| You say | It does |
| --- | --- |
| "Note this: …" | Files it in the right place, in your words |
| "What is on today?" | Shows today's tasks, and suggests |
| "Help me start this task" | Adds context and small steps |
| "What goes with this idea?" | Brings back related notes |
| "Undo that" | Takes back its last change |

You can do all of it yourself too, in the app. [The guide](guide.md) shows each page.

## 3. The app on Android

You need Android 13 or later.

1. On the phone, open [the latest version](https://github.com/hyruuk/hyvault/releases/latest), download `hyvault-X.Y.Z.apk` and open it.
2. In the app, enter your repository, as `you/my-vault`, then tap **Make the key on GitHub**. There, choose **Only select repositories**, pick your vault, generate the key and copy it.
3. Paste the key in the app and tap **Open**.
4. In **Settings → Widget and connection**, place the widget on your home screen.

[More about the app](phone.md)

## 4. The app on your computer

Download it from [the latest version](https://github.com/hyruuk/hyvault/releases/latest), and open the file:

| Your computer | The file |
| --- | --- |
| Windows | `hyvault-X.Y.Z-windows.exe` |
| Mac with an Apple chip | `hyvault-X.Y.Z-mac-arm64.dmg` |
| Mac with an Intel chip | `hyvault-X.Y.Z-mac-x64.dmg` |
| Ubuntu, Debian | `hyvault-X.Y.Z-linux.deb` |
| Another Linux | `hyvault-X.Y.Z-linux.AppImage` |

The first time, Windows and macOS warn that they do not know who made it:

- **Windows**: **More info**, then **Run anyway**.
- **macOS**: drag hyvault to Applications and open it. Then, in **System Settings → Privacy & Security**, choose **Open Anyway**.

Then connect it as [on the phone](#3-the-app-on-android), steps 2 and 3. It works without a connection too, and tells you when there is a newer version.

## 5. The web app, on Cloudflare

The same pages at an address of your own, behind your sign-in, for an iPhone or any other browser. It is free for this use, but Cloudflare asks for payment details.

Say to your assistant, on your computer:

> Put my dashboard online with me.

It runs the commands and tells you what to click. You type the secrets yourself. [The same by hand](../app/MOBILE.md)

## 6. Go further

- [A morning brief and a weekly review](agents.md#a-rhythm), when you ask or on a schedule
- [Your own rules](agents.md#your-own-rules) and [your own skills](agents.md#skills)
- [Related notes, themes and papers](cli.md#related-notes-themes-and-papers), found by your computer at night
- [Everything from a terminal](cli.md#everyday-commands)
- [Updates](operations.md#update-your-installation)
