
const mongoose = require('mongoose');
const LearningPath = require('../models/LearningPath');
const SkillGapReport = require('../models/SkillGapReport');
const { readDb, writeDb, generateId } = require('../services/store');

const isMongoReady = () =>
  mongoose.connection &&
  mongoose.connection.readyState === 1 &&
  process.env.DB_FALLBACK !== 'true';

// Learning resources and practice tasks for all default skills
const RESOURCE_CATALOG = {
  Docker: {
    title: 'Docker & Container Fundamentals',
    description: 'Learn container basics, images, containers, and how to run applications using Docker.',
    url: 'https://docs.docker.com/get-started/',
    resourceType: 'documentation',
    practiceTask: 'Create a Dockerfile for a simple Node.js application and run it inside a container.'
  },

  'Node.js': {
    title: 'Node.js Backend Architecture Guide',
    description: 'Learn Node.js fundamentals, asynchronous programming, modules, and server-side development.',
    url: 'https://nodejs.org/docs/latest/api/',
    resourceType: 'documentation',
    practiceTask: 'Build a simple Node.js server with two routes and return JSON responses.'
  },

  React: {
    title: 'Modern React Architecture & Hooks',
    description: 'Learn React components, props, state, hooks, and how to build interactive user interfaces.',
    url: 'https://react.dev/learn',
    resourceType: 'tutorial',
    practiceTask: 'Build a simple student profile page using React components and state.'
  },

  MongoDB: {
    title: 'MongoDB Database Fundamentals',
    description: 'Learn collections, documents, CRUD operations, queries, and basic database management.',
    url: 'https://www.mongodb.com/docs/manual/',
    resourceType: 'documentation',
    practiceTask: 'Create a student collection and practice inserting, finding, updating, and deleting records.'
  },

  'REST API': {
    title: 'RESTful API Design Standards',
    description: 'Understand HTTP methods, status codes, API requests, responses, and REST API basics.',
    url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP',
    resourceType: 'documentation',
    practiceTask: 'Create a simple REST API with GET, POST, PUT, and DELETE operations.'
  },

  Git: {
    title: 'Pro Git — Branching & Merge Workflows',
    description: 'Learn Git basics, commits, branches, merging, and resolving merge conflicts.',
    url: 'https://git-scm.com/book/en/v2',
    resourceType: 'book',
    practiceTask: 'Create a feature branch, make two commits, and merge the branch into your main branch.'
  },

  JavaScript: {
    title: 'JavaScript Programming Fundamentals',
    description: 'Learn variables, data types, conditions, loops, functions, arrays, objects, and asynchronous JavaScript.',
    url: 'https://javascript.info/',
    resourceType: 'tutorial',
    practiceTask: 'Create a simple calculator using JavaScript functions and conditional statements.'
  },

  SQL: {
    title: 'Relational Database Design & SQL',
    description: 'Learn tables, SQL queries, filtering, joins, relationships, and database operations.',
    url: 'https://www.postgresql.org/docs/current/tutorial.html',
    resourceType: 'documentation',
    practiceTask: 'Create two related database tables and write SQL queries using SELECT, JOIN, INSERT, and UPDATE.'
  },

  TypeScript: {
    title: 'TypeScript Beginner Guide',
    description: 'Learn TypeScript types, variables, functions, interfaces, and basic object-oriented concepts.',
    url: 'https://www.typescriptlang.org/docs/',
    resourceType: 'documentation',
    practiceTask: 'Convert a simple JavaScript student information program into TypeScript.'
  },

  Python: {
    title: 'Python Programming Tutorial',
    description: 'Learn Python variables, conditions, loops, functions, lists, and basic file handling.',
    url: 'https://docs.python.org/3/tutorial/',
    resourceType: 'documentation',
    practiceTask: 'Create a simple student result calculator using Python functions and conditions.'
  },

  Java: {
    title: 'Java Programming Fundamentals',
    description: 'Learn Java syntax, variables, loops, classes, objects, and basic OOP concepts.',
    url: 'https://dev.java/learn/',
    resourceType: 'documentation',
    practiceTask: 'Build a simple Student Management program using Java classes and objects.'
  },

  Express: {
    title: 'Express.js Getting Started',
    description: 'Learn how to create an Express server, routes, middleware, and basic REST APIs.',
    url: 'https://expressjs.com/en/starter/hello-world.html',
    resourceType: 'documentation',
    practiceTask: 'Create a small Express API with routes to add, view, and delete student records.'
  },

  'Tailwind CSS': {
    title: 'Tailwind CSS Fundamentals',
    description: 'Learn utility classes, spacing, colors, responsive design, and basic component styling.',
    url: 'https://tailwindcss.com/docs',
    resourceType: 'documentation',
    practiceTask: 'Design a responsive student profile card using Tailwind CSS.'
  },

  'Data Structures': {
    title: 'Data Structures and Algorithms',
    description: 'Understand arrays, linked lists, stacks, queues, trees, and basic searching and sorting.',
    url: 'https://www.programiz.com/dsa',
    resourceType: 'tutorial',
    practiceTask: 'Implement a stack and queue using arrays and test their basic operations.'
  },

  Teamwork: {
    title: 'Teamwork and Collaboration Guide',
    description: 'Learn team communication, task sharing, collaboration, and effective teamwork practices.',
    url: 'https://www.atlassian.com/team-playbook',
    resourceType: 'guide',
    practiceTask: 'Create a small team project plan with assigned roles, shared tasks, and weekly progress updates.'
  },

  'Problem Solving': {
    title: 'Problem Solving Practice',
    description: 'Improve logical thinking and learn to solve programming problems step by step.',
    url: 'https://www.hackerrank.com/domains/algorithms',
    resourceType: 'practice',
    practiceTask: 'Solve three beginner-level programming problems and write down the logic behind each solution.'
  }
};

// Generate a learning path for a skill gap report
exports.getOrGeneratePath = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { reportId } = req.params;

    if (!isMongoReady()) {
      const db = readDb();

      let pathObj = (db.learningPaths || []).find(
        (p) => p.reportId === reportId && p.studentProfileId === profileId
      );

      if (!pathObj) {
        const report = (db.reports || []).find(
          (r) => r.id === reportId || r._id === reportId
        );

        if (!report) {
          return res.status(404).json({
            success: false,
            error: { message: 'Report not found' }
          });
        }

        // Order: gap -> missing evidence -> partial -> matched
        const sortedItems = [...(report.items || [])].sort((a, b) => {
          const rank = {
            gap: 1,
            missing_evidence: 2,
            partial: 3,
            matched: 4
          };

          return (rank[a.status] || 5) - (rank[b.status] || 5);
        });

        const steps = sortedItems
          .filter((it) => it.status !== 'matched')
          .map((it) => {
            const fallbackInfo = RESOURCE_CATALOG[it.skillName] || {
              title: `${it.skillName} Technical Mastery`,
              description: `Structured learning materials and practical exercises for ${it.skillName}.`,
              url: 'https://developer.mozilla.org',
              resourceType: 'documentation',
              practiceTask: `Implement a simple project demonstrating ${it.skillName} fundamentals.`
            };

            return {
              id: generateId(),
              skillName: it.skillName,
              title: fallbackInfo.title,
              description: fallbackInfo.description,
              url: fallbackInfo.url,
              resourceType: fallbackInfo.resourceType || 'documentation',
              level:
                it.studentLevel && it.studentLevel !== 'None'
                  ? it.studentLevel
                  : 'Beginner',
              practiceTask: fallbackInfo.practiceTask,
              status: 'todo',
              gapType: it.status
            };
          });

        pathObj = {
          id: generateId(),
          _id: generateId(),
          studentProfileId: profileId,
          reportId,
          jobTitle: report.jobTitle,
          steps,
          completedSteps: 0,
          totalSteps: steps.length,
          createdAt: new Date().toISOString()
        };

        if (!db.learningPaths) {
          db.learningPaths = [];
        }

        db.learningPaths.push(pathObj);
        writeDb(db);
      }

      return res.status(200).json({
        success: true,
        data: pathObj
      });
    }

    // MongoDB implementation
    let learningPath = await LearningPath.findOne({
      reportId,
      studentProfileId: profileId
    });

    if (!learningPath) {
      const report = await SkillGapReport.findById(reportId);

      if (!report) {
        return res.status(404).json({
          success: false,
          error: { message: 'Report not found' }
        });
      }

      const sortedItems = [...report.items].sort((a, b) => {
        const rank = {
          gap: 1,
          missing_evidence: 2,
          partial: 3,
          matched: 4
        };

        return (rank[a.status] || 5) - (rank[b.status] || 5);
      });

      const steps = sortedItems
        .filter((it) => it.status !== 'matched')
        .map((it) => {
          const fallbackInfo = RESOURCE_CATALOG[it.skillName] || {
            title: `${it.skillName} Technical Mastery`,
            description: `Structured learning materials and practical exercises for ${it.skillName}.`,
            url: 'https://developer.mozilla.org',
            resourceType: 'documentation',
            practiceTask: `Implement a simple project demonstrating ${it.skillName} fundamentals.`
          };

          return {
            skillName: it.skillName,
            title: fallbackInfo.title,
            description: fallbackInfo.description,
            url: fallbackInfo.url,
            resourceType: fallbackInfo.resourceType || 'documentation',
            level:
              it.studentLevel && it.studentLevel !== 'None'
                ? it.studentLevel
                : 'Beginner',
            practiceTask: fallbackInfo.practiceTask,
            status: 'todo',
            gapType: it.status
          };
        });

      learningPath = await LearningPath.create({
        studentProfileId: profileId,
        reportId,
        jobTitle: report.jobTitle,
        steps,
        completedSteps: 0,
        totalSteps: steps.length
      });
    }

    res.status(200).json({
      success: true,
      data: learningPath
    });
  } catch (err) {
    next(err);
  }
};

// Update the progress status of a learning path step
exports.updateStepStatus = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { pathId, stepId } = req.params;
    const { status } = req.body;

    if (!['todo', 'in_progress', 'done'].includes(status)) {
      return res.status(400).json({
        success: false,
        error: { message: 'Invalid status' }
      });
    }

    if (!isMongoReady()) {
      const db = readDb();

      const p = (db.learningPaths || []).find(
        (item) =>
          (item.id === pathId || item._id === pathId) &&
          item.studentProfileId === profileId
      );

      if (!p) {
        return res.status(404).json({
          success: false,
          error: { message: 'Path not found' }
        });
      }

      const step = (p.steps || []).find(
        (s) => s.id === stepId || s._id === stepId
      );

      if (step) {
        step.status = status;
        p.completedSteps = p.steps.filter(
          (s) => s.status === 'done'
        ).length;

        writeDb(db);
      }

      return res.status(200).json({
        success: true,
        data: p
      });
    }

    const learningPath = await LearningPath.findOne({
      _id: pathId,
      studentProfileId: profileId
    });

    if (!learningPath) {
      return res.status(404).json({
        success: false,
        error: { message: 'Path not found' }
      });
    }

    const step = learningPath.steps.id(stepId);

    if (step) {
      step.status = status;

      learningPath.completedSteps = learningPath.steps.filter(
        (s) => s.status === 'done'
      ).length;

      await learningPath.save();
    }

    res.status(200).json({
      success: true,
      data: learningPath
    });
  } catch (err) {
    next(err);
  }
};
