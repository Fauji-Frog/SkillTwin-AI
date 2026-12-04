const mongoose = require('mongoose');

const gapItemSchema = new mongoose.Schema(
  {
    skillId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Skill'
    },
    skillName: {
      type: String,
      required: true
    },
    category: {
      type: String,
      default: 'Technical'
    },
    status: {
      type: String,
      enum: ['matched', 'partial', 'missing_evidence', 'gap'],
      required: true
    },
    aiStatus: {
      type: String
    },
    studentLevel: {
      type: String,
      default: 'None'
    },
    supportingEvidence: [
      {
        evidenceId: String,
        title: String,
        snippet: String,
        confidence: Number,
        similarity: Number
      }
    ],
    bestEvidenceId: {
      type: String,
      default: null
    },
    bestEvidenceTitle: {
      type: String,
      default: ''
    },
    evidenceSnippet: {
      type: String,
      default: ''
    },
    similarity: {
      type: Number,
      default: null
    },
    reason: {
      type: String
    },
    explanation: {
      type: String,
      default: ''
    },
    isFlagged: {
      type: Boolean,
      default: false
    },
    flagReason: {
      type: String,
      default: ''
    }
  },
  { _id: true }
);

const profileCheckSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['major', 'degree', 'experience'],
      required: true
    },
    status: {
      type: String,
      enum: ['matched', 'not_matched', 'unknown', 'not_required'],
      required: true
    },
    required: {
      type: String,
      default: ''
    },
    studentValue: {
      type: String,
      default: ''
    },
    message: {
      type: String,
      required: true
    },
    suggestion: {
      type: String,
      default: ''
    },
    isFlagged: {
      type: Boolean,
      default: false
    },
    flagReason: {
      type: String,
      default: ''
    }
  },
  { _id: false }
);

const skillGapReportSchema = new mongoose.Schema(
  {
    studentProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StudentProfile',
      required: true
    },
    circularId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JobCircular',
      required: true
    },
    jobTitle: {
      type: String,
      required: true
    },
    company: {
      type: String,
      default: 'Target Company'
    },
    matchScore: {
      type: Number,
      default: 0
    },
    totalRequired: {
      type: Number,
      default: 0
    },
    matchedCount: {
      type: Number,
      default: 0
    },
    partialCount: {
      type: Number,
      default: 0
    },
    missingCount: {
      type: Number,
      default: 0
    },
    gapCount: {
      type: Number,
      default: 0
    },
    durationMs: {
      type: Number,
      default: 0
    },
    items: [gapItemSchema],
    profileChecks: {
      type: [profileCheckSchema],
      default: []
    },
    previousReportComparison: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    disclaimer: {
      type: String,
      default: 'This is a guide, not an official decision. This report is an AI-generated tool based on your profile and uploaded evidence.'
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.models.SkillGapReport || mongoose.model('SkillGapReport', skillGapReportSchema);
