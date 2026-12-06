# MyTube - Private Video Hosting Platform

> **⚠️ AI-Generated Application**: This application was generated using AI assistance. While most features have been tested and work as intended, some edge cases or features may not function perfectly. Please report any issues you encounter.

A secure, self-hosted video sharing application designed for private organizations and teams. Invite-only sign-in.

## � Screenshots

![Sign-in Page](showcase/1.Sign-inPage.png)
*Welcome page with authentication options*

![Main Gallery](showcase/2.MainPage.png)
*Video gallery with filtering and search capabilities*

![Upload Interface](showcase/3.%20UploadPage.png)
*Bulk upload interface supporting multiple files*

## �🚀 Features

### 🎥 Video Management
- **Upload**: Drag-and-drop video uploads with progress tracking.
- **Playback**: Custom video player with support for various formats.
- **Thumbnails**: Automatic thumbnail generation using FFmpeg.
- **Organization**: Organize videos with custom Categories and Tags.
- **My Videos**: Dedicated view for users to manage their own uploads.
- **Trash**: Soft-delete functionality with a trash bin for recovery or permanent deletion.

### 🔍 Discovery & Navigation
- **Search**: Real-time search by video title.
- **Filtering**: Filter videos by Category or Tags.
- **Responsive Design**: Modern, dark-themed UI that works on desktop and mobile.

### 👤 User Management & Security
- **Sign-in**: email + password, Google and one other OpenID Connect provider (Microsoft 365, Authentik, Keycloak...). Invited emails only. Switched on and off by an admin in Settings → Sign-in.
- **User Profiles**: Customizable display names.
- **Admin Controls**:
  - Manage Users (View, Delete, Change Roles).
  - Configure Application Settings (App Title, Upload Limits).
  - Manage Categories (Add, Rename, Delete).
  - Toggle SSO/Dev Mode.

### ⚙️ Administration
- **Settings Dashboard**: Centralized control panel for all application configurations.
- **Category Management**: Create and edit categories to keep content organized.
- **Upload Limits**: Set maximum file size limits for uploads.

## 🛠️ Tech Stack

- **Frontend**: React, Tailwind CSS, Vite
- **Backend**: Node.js, Express
- **Database**: LowDB (JSON file-based database)
- **Video Processing**: FFmpeg
- **Authentication**: sessions in a signed cookie; OpenID Connect (code flow + PKCE); bcrypt passwords

## 📦 Setup & Running

### Prerequisites
- **Node.js**: Required to run the application. [Download Node.js](https://nodejs.org/)
- **FFmpeg**: Required for video processing and thumbnail generation.
  - **Windows**: Download from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/), extract, and add the `bin` folder to your System PATH.
  - **Linux**: `sudo apt install ffmpeg`
  - **Mac**: `brew install ffmpeg`

### Installation

1.  **Clone/Download the repository** to your local machine.

2.  **Install All Dependencies**:
    Open a terminal in the project root and run:
    ```bash
    npm run install-all
    ```
    *This will install dependencies for both the backend and frontend.*

### Running the Application

Simply run from the project root:

```bash
npm start
```

This will start both the backend server (port 3000) and frontend client (port 5173) simultaneously.

**Access the App**: Open your browser and navigate to `http://localhost:5173`.

### ⚠️ Important Notes
- **First start**: open the site and create the first admin on the setup page (only works while there are no users). Then invite people under Settings → Sign-in.
- **Google / other SSO** (optional): Settings → Sign-in. Set the public address first, copy the redirect address it shows into Google Cloud (or your provider), paste the client ID and secret, switch it on. Secrets are stored encrypted and never shown again. Only invited emails can sign in.
- **Demo copy**: `AUTH_MODE=demo` shows a picker of made-up people (never use with real data). Cloudflare Access sign-in was removed.
- **Database**: All data is stored locally in `server/db.json`. Do not delete this file unless you want to reset the database.

## 📝 Configuration

Configuration is stored in `server/db.json`. You can modify settings via the **Settings** page in the application if you are an admin.
