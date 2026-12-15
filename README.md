# 💰 Account V2 - Personal Finance Manager

A modern, robust, and full-featured personal finance management application. Built with a clean architecture using **Next.js 16**, **NestJS 11**, and **Supabase**.

[![CI](https://img.shields.io/github/actions/workflow/status/CrokNoks/account/ci.yml?branch=main&label=CI)](https://github.com/CrokNoks/account/actions/workflows/ci.yml)
![Version](https://img.shields.io/github/v/tag/CrokNoks/account?filter=v*&label=version)
![License](https://img.shields.io/github/license/CrokNoks/account)
![Node](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FCrokNoks%2Faccount%2Fmain%2Ffunctions%2Fpackage.json&query=%24.engines.node&label=node&logo=nodedotjs)
![Next.js](https://img.shields.io/github/package-json/dependency-version/CrokNoks/account/next?filename=frontend/package.json&label=Next.js&logo=next.js)
![NestJS](https://img.shields.io/github/package-json/dependency-version/CrokNoks/account/%40nestjs/core?filename=functions/package.json&label=NestJS&logo=nestjs)
![Supabase](https://img.shields.io/github/package-json/dependency-version/CrokNoks/account/%40supabase/supabase-js?filename=functions/package.json&label=Supabase&logo=supabase)
![TailwindCSS](https://img.shields.io/github/package-json/dependency-version/CrokNoks/account/dev/tailwindcss?filename=frontend/package.json&label=Tailwind%20CSS&logo=tailwindcss)

## ✨ Key Features

- **👥 Multi-Account Sharing**: Create multiple bank accounts and share them with other users with specific permissions (Read/Write).
- **📅 Period-Based Budgeting**: Organize your finances into custom financial periods with dedicated budgets per category.
- **🔄 Recurring Transactions**: Automate your monthly expenses and income. Injected as "Pending" at the start of each period for verification.
- **⏳ Pre-authorization & Pending Status**: Track transactions that are not yet cleared at the bank (e.g., gas station pre-auths, upcoming rent).
- **✅ Bank Reconciliation**: Easily match your app transactions with your bank statement (pointing system).
- **🤖 Smart Rules & Category Prediction**: Rules of the form "if the description contains X, then category Y and tags Z" are applied on import, and the category is predicted from the description (rules first). See `docs/smart-rules.md`.
- **📊 Comprehensive Reporting**:
  - **Evolution Charts**: Track your balance and cash flow over time.
  - **Budget Breakdown**: Visualize your spending vs. budget in real-time.
  - **Forecasts**: Predictive balance based on planned expenses and income.
- **⌨️ Power User Shortcuts**: Navigate the app with F2 (Today), F3 (Transactions), F4 (Analysis), F5 (Budgets) and F6 (Due dates).
- **🌍 Internationalization**: Full support for English and French.

## 🚀 Tech Stack

### Frontend
- **Framework**: Next.js 16 (App Router)
- **State Management**: Zustand
- **Data Fetching**: TanStack Query (React Query) v5
- **Styling**: Tailwind CSS 4 + Shadcn/UI (Radix UI)
- **Internationalization**: next-intl
- **Icons**: Lucide React

### Backend
- **Framework**: NestJS 11
- **Deployment**: Firebase Functions
- **Auth & Database**: Supabase (PostgreSQL)
- **Validation**: Class-validator & Class-transformer

## 🛠️ Project Structure

```text
├── frontend/             # Next.js web application
├── functions/            # NestJS API (Firebase Functions)
├── supabase/             # Database migrations and SQL tests
├── docs/                 # Documentation of the existing code, per module
├── specs/                # Short specs of each development cycle
├── http/                 # httpYac scenarios (real-condition API checks)
├── scripts/              # Release and utility scripts
├── .github/              # CI and deployment workflows
└── README.md             # This file
```

## 📦 Getting Started

### 1. Prerequisites
- Node.js 24
- Firebase CLI (`npm install -g firebase-tools`)
- Supabase CLI and a Supabase project (or `supabase start` for a local one)

### 2. Installation
```bash
# Install root dependencies
npm install

# Install frontend dependencies
cd frontend && npm install --legacy-peer-deps

# Install functions dependencies
cd ../functions && npm install
```

### 3. Environment Setup
Copy `functions/.env.example` to `functions/.env` and `frontend/.env.example` to `frontend/.env.local`.

**Functions (`functions/.env`):**
```env
SUPABASE_URL=your_url
SUPABASE_ANON_KEY=your_anon_key
SUPABASE_JWT_SECRET=your_jwt_secret
PORT=8080
```

**Frontend (`frontend/.env.local`):**
```env
NEXT_PUBLIC_API_URL=http://localhost:8080
NEXT_PUBLIC_SUPABASE_URL=your_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
```

### 4. Database Setup
Apply migrations to your Supabase project:
```bash
supabase db push --linked
```

### 5. Running Locally
```bash
# Start frontend (from /frontend)
npx next dev -p 3000

# Start backend (from /functions)
npm run start
```

### 6. Full Verification
Run before any release (all commands must pass). The `CI` workflow runs the back and front type checks and tests on every push to `main`.
```bash
# Backend (from /functions; e2e uses fake repositories, no Supabase needed)
npx tsc --noEmit && npm run deps:check && npm run build && npx jest && npm run test:e2e

# Frontend (from /frontend)
npx tsc --noEmit && npm run build && npm test

# SQL tests (from the root; prerequisite: local Supabase started with `supabase start`, and `psql` installed)
npm run test:sql
```
`npm run test:sql` runs every `supabase/tests/*_test.sql`, names the failing files and exits non-zero if any failed. `SQL_TEST_DB_URL` overrides the database URL (default: local Supabase, port 54322; only `127.0.0.1` or `localhost` accepted). `SQL_TEST_DIR` overrides the folder of test files (default: `supabase/tests`).

## 🚢 Deployment

Deployment is driven by git tags, from the root of the repository:

```bash
npm run release:minor   # new feature
npm run release:patch   # fix
```

The release creates a `v*` tag, which triggers two GitHub workflows: "Deploy to Firebase Hosting" (frontend) and "Deploy Functions to Firebase" (API). Each one tests and deploys its app only if it changed since the previous tag.

Database migrations are applied separately, once the API is deployed:

```bash
supabase db push --linked
supabase migration list
```

## 📄 License

Distributed under the MIT License. See `LICENSE` for more information.
