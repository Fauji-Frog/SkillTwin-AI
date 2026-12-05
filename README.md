# SkillTwin AI
### AI-Powered Student Skill Analysis and Career Skill Gap Identification System

## About the Project

SkillTwin AI is an AI-powered platform designed to analyze students' technical skills based on their academic work and projects.

It helps students understand their current skill levels, identify skill gaps, and discover what they need to learn for their desired careers.

## Key Features

- **AI-Based Skill Analysis:** Analyzes students' academic performance and project work to estimate their technical skill levels.
- **Career Skill Gap Analysis:** Compares students' current skills with the skills required for a selected job role.
- **Personalized Learning Recommendations:** Suggests learning tasks and projects based on identified skill gaps.
- **Project-Based Evaluation:** Uses submitted projects to evaluate and update students' skill levels.
- **Career Readiness Insights:** Helps students understand their progress toward career goals.

## Project Goal

The main goal of SkillTwin AI is to bridge the gap between academic learning and industry skill requirements through AI-driven skill analysis and personalized recommendations.

## Technologies

To be updated as development progresses.

## Team - LadyBug

| Name | Student ID | GitHub |
|---|---|---|
| Sabiha Hossain Farin | 241-35-133 | [GitHub](https://github.com/sabihafarin) |
| Faujia Haque | 241-35-134 | [GitHub](https://github.com/Fauji-Frog) |
| Asmaul Husna Nipun | 241-35-230 | [GitHub](https://github.com/nipun230) |

## Project Status

Currently under development as an academic Capstone Project.

---

## Authentication Module (FR-01)

- **User Registration:** Enforces valid full name, university email format, strong password (8+ characters, uppercase, lowercase, numbers, and special characters), password confirmation match, student ID, and academic department.
- **Login Functionality:** Provides a login form with autofill restrictions, non-standard DOM input identifiers, and show/hide password visibility.
- **Secure Password Handling:** Passwords are salted and hashed using bcrypt (10 rounds). No credentials or secrets are hardcoded in source code; seed credentials use environment variables (`SEED_STUDENT_PASSWORD` / `SEED_DEFAULT_PASSWORD`).
- **User Isolation:** Every evidence, skill, circular, and report is associated with the authenticated user's profile (`req.user.profileId`), keeping each user's workspace separate.

## Core Feature Implementations (FR-04 to FR-13)

- **Evidence Upload & Text Extraction (FR-04 to FR-07):** Supports file uploads such as PDF (`pdf-parse`), DOCX (`mammoth`), and text/code files. Extracted chunks are stored in the `EvidenceChunk` collection. Evidence deletion also removes related files, chunks, and reports.
- **Job Circular Processing (FR-08, FR-09):** Supports pasted job circular text and PDF/DOCX uploads. Extracts skills using keyword matching with word-boundary checking. Extracted requirements remain unconfirmed by default. Users can review and confirm the requirements before analysis.
- **Evidence-Grounded Gap Analysis (FR-10 to FR-13, FR-24):** Compares job requirements with actual extracted evidence text rather than relying only on skill tags. Classifies results as `matched`, `partial`, `missing_evidence`, or `gap`. Includes analysis duration (`durationMs`) and persistent evidence flagging with non-destructive recalculation.

## Authentication and Role-Based Access Control

SkillTwin AI uses authentication and role-based authorization to protect its API routes.

### User Roles

The system supports two user roles:

- **Student:** Can access student-specific features and protected student routes.
- **Admin:** A separate role defined in the user model for administrative access.

### Authentication

Protected routes require an authenticated user.

- **401 Unauthorized:** Returned when authentication is missing or the user is not authenticated.

### Role-Based Authorization

The `requireRole` middleware checks whether the authenticated user's role is allowed to access a route.

- If the user's role is permitted, the request continues.
- If the user's role is not permitted, the API returns **403 Forbidden**.

### Student-Only Routes

The following routes use authentication and student-role authorization:

- Dashboard routes
- Job circular routes
- Student skill routes

### Access Control Middleware

The role-based authorization logic is implemented in:

`server/src/middleware/requireRole.js`

This middleware helps prevent users from accessing routes outside their assigned permissions.
