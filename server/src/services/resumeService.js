const PDFDocument = require('pdfkit');
const { computeTotalExperienceMonths } = require('../utils/experienceUtils');

function formatMonthsHuman(totalMonths) {
  const m = Number(totalMonths) || 0;
  if (m <= 0) return '';
  const yrs = Math.floor(m / 12);
  const rem = m % 12;
  const parts = [];
  if (yrs > 0) parts.push(`${yrs} ${yrs === 1 ? 'year' : 'years'}`);
  if (rem > 0) parts.push(`${rem} ${rem === 1 ? 'month' : 'months'}`);
  return parts.join(' ');
}

function formatDateMonthYear(rawDate) {
  if (!rawDate) return '';
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function ensureSpace(doc, neededHeight = 72) {
  if (doc.y + neededHeight > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
}

function renderSectionHeading(doc, title, contentWidth) {
  ensureSpace(doc, 60);
  doc.moveDown(0.5);
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor('#0F172A')
    .text(title.toUpperCase(), { width: contentWidth });
  const lineY = doc.y + 2;
  doc
    .strokeColor('#CBD5E1')
    .lineWidth(0.8)
    .moveTo(doc.page.margins.left, lineY)
    .lineTo(doc.page.margins.left + contentWidth, lineY)
    .stroke();
  doc.moveDown(0.4);
}

/**
 * Generates a clean multi-page PDF resume Buffer strictly from the authenticated student's data.
 * Empty sections are omitted gracefully and long text wraps automatically.
 */
function buildResumePdfBuffer({
  user = {},
  profile = {},
  studentSkills = [],
  processedEvidences = []
} = {}) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 50, bottom: 50, left: 50, right: 50 },
        info: {
          Title: `${user.name || 'Student'} - SkillTwin Resume`,
          Author: user.name || 'SkillTwin Student'
        }
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      // 1. Header
      const displayName = (user.name || '').trim() || 'Student Resume';
      doc
        .font('Helvetica-Bold')
        .fontSize(20)
        .fillColor('#0F172A')
        .text(displayName, { width: contentWidth });

      const contactParts = [];
      if (user.email) contactParts.push(user.email);
      if (profile.studentId) contactParts.push(`ID: ${profile.studentId}`);
      if (profile.department) contactParts.push(profile.department);
      if (profile.batch) contactParts.push(`Batch: ${profile.batch}`);

      if (contactParts.length > 0) {
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#475569')
          .text(contactParts.join('  |  '), { width: contentWidth });
      }

      const eduParts = [profile.degreeLevel, profile.degreeProgram, profile.major].filter(
        (v) => typeof v === 'string' && v.trim().length > 0
      );
      if (eduParts.length > 0) {
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#334155')
          .text(eduParts.join(' — '), { width: contentWidth });
      }

      // 2. Summary
      if (typeof profile.summary === 'string' && profile.summary.trim()) {
        renderSectionHeading(doc, 'Professional Summary', contentWidth);
        doc
          .font('Helvetica')
          .fontSize(10)
          .fillColor('#1E293B')
          .text(profile.summary.trim(), { width: contentWidth, lineGap: 2 });
      }

      // 3. Career Interests
      const interests = Array.isArray(profile.careerInterests)
        ? profile.careerInterests.filter((c) => typeof c === 'string' && c.trim())
        : [];
      if (interests.length > 0) {
        renderSectionHeading(doc, 'Career Interests', contentWidth);
        doc
          .font('Helvetica')
          .fontSize(10)
          .fillColor('#1E293B')
          .text(interests.join(' • '), { width: contentWidth, lineGap: 2 });
      }

      // 4. Recorded Skills (with optional evidence-backed label from student's own processed evidences)
      if (Array.isArray(studentSkills) && studentSkills.length > 0) {
        const backedSkillIds = new Set();
        const backedSkillNames = new Set();

        for (const ev of processedEvidences || []) {
          if (ev.status !== 'processed') continue;
          const sid = (ev.skillId?._id || ev.skillId?.id || ev.skillId || '').toString();
          if (sid) backedSkillIds.add(sid);
          const sname = (ev.skillName || ev.skillId?.name || '').trim().toLowerCase();
          if (sname) backedSkillNames.add(sname);
        }

        renderSectionHeading(doc, 'Skills', contentWidth);
        for (const ss of studentSkills) {
          ensureSpace(doc, 22);
          const sId = (ss.skillId?._id || ss.skillId?.id || ss.skillId || '').toString();
          const skillName = ss.skillId?.name || ss.skillName || 'Skill';
          const level = ss.level || 'Beginner';
          const isBacked =
            (sId && backedSkillIds.has(sId)) || backedSkillNames.has(skillName.trim().toLowerCase());

          const label = isBacked ? `• ${skillName} (${level}) — evidence-backed` : `• ${skillName} (${level})`;
          doc
            .font('Helvetica')
            .fontSize(10)
            .fillColor('#1E293B')
            .text(label, { width: contentWidth });
        }
      }

      // 5. Experience
      const experiences = Array.isArray(profile.experience) ? profile.experience : [];
      if (experiences.length > 0) {
        const totalMonths =
          typeof profile.totalExperienceMonths === 'number'
            ? profile.totalExperienceMonths
            : computeTotalExperienceMonths(experiences);
        const totalHuman = formatMonthsHuman(totalMonths);

        renderSectionHeading(
          doc,
          totalHuman ? `Experience (Total: ${totalHuman})` : 'Experience',
          contentWidth
        );

        for (const exp of experiences) {
          ensureSpace(doc, 55);
          const headerParts = [exp.title || 'Role'];
          if (exp.organization) headerParts.push(`at ${exp.organization}`);
          if (exp.type) headerParts.push(`[${exp.type}]`);

          doc
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .fillColor('#0F172A')
            .text(headerParts.join(' '), { width: contentWidth });

          const startStr = formatDateMonthYear(exp.startDate);
          const endStr = exp.isCurrent ? 'Present' : formatDateMonthYear(exp.endDate);
          if (startStr || endStr) {
            doc
              .font('Helvetica-Oblique')
              .fontSize(9)
              .fillColor('#475569')
              .text(`${startStr}${endStr ? ` - ${endStr}` : ''}`, { width: contentWidth });
          }

          if (exp.description && String(exp.description).trim()) {
            doc
              .font('Helvetica')
              .fontSize(9.5)
              .fillColor('#1E293B')
              .text(String(exp.description).trim(), { width: contentWidth, lineGap: 1.5 });
          }
          doc.moveDown(0.35);
        }
      }

      // 6. Projects
      const projects = Array.isArray(profile.projects) ? profile.projects : [];
      if (projects.length > 0) {
        renderSectionHeading(doc, 'Projects', contentWidth);
        for (const proj of projects) {
          if (!proj || (!proj.title && !proj.description)) continue;
          ensureSpace(doc, 48);
          doc
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .fillColor('#0F172A')
            .text(proj.title || 'Project', { width: contentWidth });
          if (proj.description && String(proj.description).trim()) {
            doc
              .font('Helvetica')
              .fontSize(9.5)
              .fillColor('#1E293B')
              .text(String(proj.description).trim(), { width: contentWidth, lineGap: 1.5 });
          }
          doc.moveDown(0.35);
        }
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  buildResumePdfBuffer
};
