import type { ExamType, LanguageCode, MasteryLevel, PracticeLevel, ResourceKind } from '../domain/types';

export interface Translations {
  appName: string;
  nav: {
    dashboard: string;
    courses: string;
    exams: string;
    revision: string;
    settings: string;
  };
  actions: {
    addCourse: string;
    addExam: string;
    addYear: string;
    addSemester: string;
    addModule: string;
    addTopic: string;
    addResource: string;
    save: string;
    cancel: string;
    confirm: string;
    close: string;
    delete: string;
    edit: string;
    archive: string;
    unarchive: string;
    duplicateRetake: string;
    moveSemester: string;
    copyPrompt: string;
    copied: string;
    exportBackup: string;
    verifyBackup: string;
    restoreBackup: string;
    loadSample: string;
    clearDemo: string;
    openYoutube: string;
    backToCourses: string;
  };
  dashboard: {
    title: string;
    emptyTitle: string;
    emptyBody: string;
    activeSemester: string;
    upcomingExams: string;
    noUpcomingExams: string;
    semesterCourses: string;
    noCoursesInSemester: string;
    backupReminder: string;
    today: string;
    daysLeft: (n: number) => string;
    daysAgo: (n: number) => string;
    topicsMasteredSummary: (mastered: number, total: number) => string;
  };
  courses: {
    title: string;
    subtitle: string;
    allCoursesToggle: string;
    activeLabel: string;
    setActive: string;
    archivedSemesters: string;
    emptyYearHint: string;
    noTopicsYet: string;
    noModulesYet: string;
    masteryLabel: string;
    practiceLabel: string;
    sampleTag: string;
    creditsUnit: string;
    needsLink: string;
  };
  importModal: {
    title: string;
    tabJson: string;
    tabManual: string;
    tabDuplicate: string;
    externalAiBanner: string;
    copyPromptStep: string;
    pasteJsonLabel: string;
    uploadJsonBtn: string;
    destinationSemester: string;
    previewTitle: string;
    confirmImport: string;
    copyCorrection: string;
    courseNameLabel: string;
    courseNameHeLabel: string;
    courseCodeLabel: string;
    lecturerLabel: string;
    creditsLabel: string;
    moodleUrlLabel: string;
    sourceCourseLabel: string;
    retakeNote: string;
    needSemesterFirst: string;
    researchAssistantTitle: string;
    researchAssistantHint: string;
    copyResearchAndOpenGemini: string;
    copyVerificationPrompt: string;
    copyFormattingPromptShort: string;
    copyJsonFixPrompt: string;
    editTemplatesLink: string;
    showPromptFallback: string;
    hidePromptFallback: string;
    clipboardFallbackLabel: (label: string) => string;
    promptLabelResearch: string;
    promptLabelVerification: string;
    promptLabelFormatting: string;
    promptLabelJsonFix: string;
  };
  exams: {
    title: string;
    subtitle: string;
    noExams: string;
    moedBOptIn: string;
    moedBExcludedNote: string;
    markCompleted: string;
    completed: string;
    dateLabel: string;
    timeLabel: string;
    typeLabel: string;
    courseLabel: string;
    customLabel: string;
    israelTzNote: string;
  };
  settings: {
    title: string;
    subtitle: string;
    languageSection: string;
    youtubeSection: string;
    youtubeStandard: string;
    youtubeStandardHint: string;
    youtubeNoCookie: string;
    youtubeNoCookieHint: string;
    backupSection: string;
    backupHint: string;
    lastExport: string;
    lastVerified: string;
    never: string;
    schemaSection: string;
    schemaHint: string;
    demoSection: string;
    demoHint: string;
    versionSection: string;
    timezoneLabel: string;
    unexportedChanges: (n: number) => string;
    minimalExample: string;
    completeExample: string;
    moduleExample: string;
    topicCount: (n: number) => string;
    promptTemplatesSection: string;
    promptTemplatesHint: string;
    templateTabResearch: string;
    templateTabVerification: string;
    templateTabFormatting: string;
    templateTabJsonFix: string;
    templateStatusDefault: string;
    templateStatusCustom: string;
    saveTemplate: string;
    restoreDefault: string;
    restoreAllDefaults: string;
    schemaSyncNote: string;
  };
  mastery: Record<MasteryLevel, string>;
  practice: Record<PracticeLevel, string>;
  examTypes: Record<ExamType, string>;
  resourceKinds: Record<ResourceKind, string>;
}

export const TRANSLATIONS: Record<LanguageCode, Translations> = {
  en: {
    appName: 'StudyOS',
    nav: {
      dashboard: 'Dashboard',
      courses: 'Courses',
      exams: 'Exams',
      revision: 'Revision',
      settings: 'Settings',
    },
    actions: {
      addCourse: 'Add Course',
      addExam: 'Add Exam',
      addYear: 'Add Year',
      addSemester: 'Add Semester',
      addModule: 'Add Module',
      addTopic: 'Add Topic',
      addResource: 'Add Resource',
      save: 'Save',
      cancel: 'Cancel',
      confirm: 'Confirm',
      close: 'Close',
      delete: 'Delete',
      edit: 'Edit',
      archive: 'Archive',
      unarchive: 'Restore',
      duplicateRetake: 'Duplicate for Retake',
      moveSemester: 'Move Semester',
      copyPrompt: 'Copy AI Formatting Prompt',
      copied: 'Copied',
      exportBackup: 'Export Portable Backup',
      verifyBackup: 'Verify Backup File',
      restoreBackup: 'Restore Backup',
      loadSample: 'Load SCE Year 1 Sample',
      clearDemo: 'Remove Sample Courses',
      openYoutube: 'Open on YouTube',
      backToCourses: 'Courses',
    },
    dashboard: {
      title: 'Dashboard',
      emptyTitle: 'Start your engineering degree workspace',
      emptyBody:
        'Import a course generated from your Gemini chat, add your first semester manually, restore an existing backup from Google Drive, or load the labeled SCE Year 1 sample structure.',
      activeSemester: 'Active Semester',
      upcomingExams: 'Upcoming Exams',
      noUpcomingExams: 'No active upcoming exams scheduled.',
      semesterCourses: 'Active Semester Courses',
      noCoursesInSemester: 'No courses in this semester yet.',
      backupReminder: 'Export a fresh portable backup to Google Drive or local storage to protect recent changes.',
      today: 'Today',
      daysLeft: (n) => (n === 1 ? '1 day left' : `${n} days left`),
      daysAgo: (n) => (n === 1 ? '1 day ago' : `${n} days ago`),
      topicsMasteredSummary: (m, t) => `${m} / ${t} confident or mastered`,
    },
    courses: {
      title: 'Courses & Semesters',
      subtitle: 'Organize academic years, semesters, retakes, and course syllabi.',
      allCoursesToggle: 'Show archived',
      activeLabel: 'Active',
      setActive: 'Set Active',
      archivedSemesters: 'Archived Semesters',
      emptyYearHint: 'No semesters in this academic year yet.',
      noTopicsYet: 'No topics added to this module yet.',
      noModulesYet: 'No modules in this course yet. Add a module manually or import a structured JSON course.',
      masteryLabel: 'Mastery',
      practiceLabel: 'Practice',
      sampleTag: 'Sample',
      creditsUnit: 'credits',
      needsLink: 'Needs link',
    },
    importModal: {
      title: 'Add Course',
      tabJson: 'Import from Gemini JSON',
      tabManual: 'Create Manually',
      tabDuplicate: 'Duplicate for Retake',
      externalAiBanner:
        'Zero API cost workflow: copy the StudyOS formatting prompt into your existing Google One Gemini conversation, then paste or upload the JSON response here.',
      copyPromptStep: '1. Copy Formatting Prompt (includes Schema v1.1 + Example)',
      pasteJsonLabel: '2. Paste Gemini JSON output',
      uploadJsonBtn: 'Upload .json file',
      destinationSemester: 'Destination Semester',
      previewTitle: 'Validation Preview',
      confirmImport: 'Confirm Import',
      copyCorrection: 'Copy JSON Fix Prompt (with errors)',
      courseNameLabel: 'Course Name (Required)',
      courseNameHeLabel: 'Hebrew Title (Optional)',
      courseCodeLabel: 'Course Code (Preserves leading zeros, e.g. 0300141)',
      lecturerLabel: 'Lecturer (Optional)',
      creditsLabel: 'Credits (Optional)',
      moodleUrlLabel: 'Moodle HTTPS Link (Optional)',
      sourceCourseLabel: 'Course to Duplicate',
      retakeNote:
        'Creates an independent course instance with fresh internal IDs and clean 0% progress. Your original semester stays untouched.',
      needSemesterFirst: 'Create an Academic Year and Semester first to place this course.',
      researchAssistantTitle: 'Gemini Syllabus Research Assistant',
      researchAssistantHint:
        'Copy the research prompt to open Gemini, attach your official university syllabus, run the syllabus verification check, format as JSON, or use the JSON Fix prompt if validation fails.',
      copyResearchAndOpenGemini: 'Copy Research Prompt & Open Gemini',
      copyVerificationPrompt: 'Copy Syllabus Verification Prompt',
      copyFormattingPromptShort: 'Copy JSON Formatting Prompt',
      copyJsonFixPrompt: 'Copy JSON Fix Prompt',
      editTemplatesLink: 'Edit templates in Settings',
      showPromptFallback: 'View / select prompt text',
      hidePromptFallback: 'Hide prompt text',
      clipboardFallbackLabel: (label) => `Selectable fallback — ${label} (Ctrl/Cmd+C):`,
      promptLabelResearch: 'Research Prompt (with Schema v1.1)',
      promptLabelVerification: 'Syllabus Verification Prompt',
      promptLabelFormatting: 'JSON Formatting Prompt (with Schema v1.1)',
      promptLabelJsonFix: 'JSON Fix Prompt (Markdown copy block)',
    },
    exams: {
      title: 'Exams',
      subtitle: 'Calendar dates evaluated in Asia/Jerusalem timezone. Independent of course imports.',
      noExams: 'No exams added yet. Add Moed A, Moed B, midterms, or quizzes directly.',
      moedBOptIn: 'Attending Moed B (include in countdown)',
      moedBExcludedNote: 'Moed B is hidden from countdowns until you explicitly opt in.',
      markCompleted: 'Mark completed',
      completed: 'Completed',
      dateLabel: 'Exam Date',
      timeLabel: 'Time (Optional)',
      typeLabel: 'Assessment Type',
      courseLabel: 'Course',
      customLabel: 'Custom Label',
      israelTzNote: 'Dates use Israel local calendar boundaries (Asia/Jerusalem).',
    },
    settings: {
      title: 'Settings & Backups',
      subtitle: 'Language, YouTube Premium embed behavior, Google Drive portable backups, and Schema v1.1 tools.',
      languageSection: 'Language & Direction',
      youtubeSection: 'YouTube Playback & Premium',
      youtubeStandard: 'Standard YouTube embed (www.youtube.com)',
      youtubeStandardHint:
        'Recommended for YouTube Premium: uses your active browser YouTube session where supported. On iPad/iPhone Safari, use "Open on YouTube" for guaranteed ad-free Premium playback.',
      youtubeNoCookie: 'Privacy-enhanced embed (youtube-nocookie.com)',
      youtubeNoCookieHint: 'Does not send browser YouTube cookies (will not apply YouTube Premium inside embeds).',
      backupSection: 'Portable Backups (Google Drive / Local)',
      backupHint:
        'Export a single verified JSON snapshot containing every year, semester, course, topic, progress record, and exam. Save it directly into your synced Google Drive "StudyOS-Backups" folder ($0 across all 4 devices).',
      lastExport: 'Last backup export',
      lastVerified: 'Last verified read-only',
      never: 'Never',
      schemaSection: 'External AI Contract (Schema v1.1)',
      schemaHint: 'Generate courses free using your Google One Gemini chat with the exact live schema.',
      demoSection: 'Sample Data',
      demoHint: 'Remove labeled SCE sample courses without affecting any courses you created or imported.',
      versionSection: 'Application & Storage',
      timezoneLabel: 'Timezone',
      unexportedChanges: (n) => `Unexported changes: ${n}`,
      minimalExample: 'Minimal Example',
      completeExample: 'Complete Example',
      moduleExample: 'Module Example',
      topicCount: (n) => (n === 1 ? '1 topic' : `${n} topics`),
      promptTemplatesSection: 'Gemini Prompt Templates',
      promptTemplatesHint:
        'Customize the Research, Syllabus Verification, JSON Formatting, and JSON Fix prompts used in Add Course & Edit JSON. Changes are saved locally and included in portable backups.',
      templateTabResearch: 'Research Prompt',
      templateTabVerification: 'Syllabus Verification',
      templateTabFormatting: 'JSON Formatting',
      templateTabJsonFix: 'JSON Fix',
      templateStatusDefault: 'Default template',
      templateStatusCustom: 'Customized',
      saveTemplate: 'Save Template',
      restoreDefault: 'Restore Default',
      restoreAllDefaults: 'Restore All Defaults',
      schemaSyncNote:
        'The live StudyOS Schema v1.1 contract and a valid passing example are appended automatically when copying so prompts stay synchronized with future schema updates.',
    },
    mastery: {
      0: 'Not studied',
      1: 'Weak',
      2: 'Developing',
      3: 'Confident',
      4: 'Mastered',
    },
    practice: {
      0: 'Not attempted',
      1: 'Attempted',
      2: 'With assistance',
      3: 'Solved independently',
    },
    examTypes: {
      moed_a: 'Moed A',
      moed_b: 'Moed B',
      final: 'Final Exam',
      midterm: 'Midterm',
      quiz: 'Quiz',
      custom: 'Custom',
    },
    resourceKinds: {
      lecture: 'Lecture',
      explanation: 'Explanation',
      visualization: 'Visualization',
      example: 'Worked Example',
      proof: 'Proof',
      revision: 'Revision',
      website: 'Website',
      pdf: 'PDF',
      textbook: 'Textbook',
    },
  },
  he: {
    appName: 'StudyOS',
    nav: {
      dashboard: 'לוח בקרה',
      courses: 'קורסים',
      exams: 'מבחנים',
      revision: 'חזרה וטעויות',
      settings: 'הגדרות',
    },
    actions: {
      addCourse: 'הוספת קורס',
      addExam: 'הוספת מבחן',
      addYear: 'הוספת שנה',
      addSemester: 'הוספת סמסטר',
      addModule: 'הוספת מודול',
      addTopic: 'הוספת נושא',
      addResource: 'הוספת משאב',
      save: 'שמירה',
      cancel: 'ביטול',
      confirm: 'אישור',
      close: 'סגירה',
      delete: 'מחיקה',
      edit: 'עריכה',
      archive: 'העברה לארכיון',
      unarchive: 'שחזור מארכיון',
      duplicateRetake: 'שכפול לקורס חוזר',
      moveSemester: 'העברת סמסטר',
      copyPrompt: 'העתקת פרומפט לעיצוב AI',
      copied: 'הועתק',
      exportBackup: 'ייצוא גיבוי נייד',
      verifyBackup: 'אימות קובץ גיבוי',
      restoreBackup: 'שחזור מגיבוי',
      loadSample: 'טעינת מבנה דוגמה SCE שנה א׳',
      clearDemo: 'הסרת קורסי דוגמה',
      openYoutube: 'פתיחה ב-YouTube',
      backToCourses: 'קורסים',
    },
    dashboard: {
      title: 'לוח בקרה',
      emptyTitle: 'התחל את סביבת הלימודים להנדסת חשמל',
      emptyBody:
        'ייבא קורס משיחת Gemini שלך, הוסף סמסטר ראשון ידנית, שחזר גיבוי מ-Google Drive או טען את מבנה הדוגמה המסומן של שנה א׳ ב-SCE.',
      activeSemester: 'סמסטר פעיל',
      upcomingExams: 'מבחנים קרובים',
      noUpcomingExams: 'אין מבחנים פעילים מתוזמנים.',
      semesterCourses: 'קורסים בסמסטר הפעיל',
      noCoursesInSemester: 'עדיין אין קורסים בסמסטר זה.',
      backupReminder: 'מומלץ לייצא גיבוי נייד ל-Google Drive או למחשב כדי לשמור על השינויים האחרונים.',
      today: 'היום',
      daysLeft: (n) => (n === 1 ? 'עוד יום אחד' : `עוד ${n} ימים`),
      daysAgo: (n) => (n === 1 ? 'לפני יום' : `לפני ${n} ימים`),
      topicsMasteredSummary: (m, t) => `${m} / ${t} בטוחים או נשלטים`,
    },
    courses: {
      title: 'קורסים וסמסטרים',
      subtitle: 'ניהול שנות לימוד, סמסטרים, קורסים חוזרים וסילבוסים.',
      allCoursesToggle: 'הצג ארכיון',
      activeLabel: 'פעיל',
      setActive: 'הגדר כפעיל',
      archivedSemesters: 'סמסטרים בארכיון',
      emptyYearHint: 'אין עדיין סמסטרים בשנת לימודים זו.',
      noTopicsYet: 'עדיין לא נוספו נושאים למודול זה.',
      noModulesYet: 'אין עדיין מודולים בקורס. הוסף מודול ידנית או ייבא קובץ JSON מובנה.',
      masteryLabel: 'שליטה',
      practiceLabel: 'תרגול',
      sampleTag: 'דוגמה',
      creditsUnit: 'נ״ז',
      needsLink: 'חסר קישור',
    },
    importModal: {
      title: 'הוספת קורס',
      tabJson: 'ייבוא JSON מ-Gemini',
      tabManual: 'יצירה ידנית',
      tabDuplicate: 'שכפול לקורס חוזר',
      externalAiBanner:
        'ללא עלות API: העתק את הפרומפט אל שיחת ה-Gemini הקיימת שלך ב-Google One, והדבק או העלה כאן את פלט ה-JSON.',
      copyPromptStep: '1. העתקת פרומפט עיצוב (כולל סכימה v1.1 + דוגמה)',
      pasteJsonLabel: '2. הדבקת פלט JSON מ-Gemini',
      uploadJsonBtn: 'העלאת קובץ .json',
      destinationSemester: 'סמסטר יעד',
      previewTitle: 'תצוגה מקדימה ואימות',
      confirmImport: 'אישור ייבוא',
      copyCorrection: 'העתקת פרומפט תיקון JSON (עם השגיאות)',
      courseNameLabel: 'שם הקורס (חובה)',
      courseNameHeLabel: 'שם בעברית (אופציונלי)',
      courseCodeLabel: 'מספר קורס (שומר אפסים מובילים, למשל 0300141)',
      lecturerLabel: 'מרצה (אופציונלי)',
      creditsLabel: 'נקודות זכות (אופציונלי)',
      moodleUrlLabel: 'קישור Moodle מאובטח HTTPS (אופציונלי)',
      sourceCourseLabel: 'קורס לשכפול',
      retakeNote:
        'יוצר מופע קורס עצמאי עם מזהים חדשים והתקדמות נקייה (0%). הסמסטר המקורי נשאר ללא שינוי.',
      needSemesterFirst: 'יש ליצור שנת לימודים וסמסטר לפני הוספת קורס.',
      researchAssistantTitle: 'עוזר מחקר סילבוס ב-Gemini',
      researchAssistantHint:
        'העתק את פרומפט המחקר ופתיחת Gemini, צרף את הסילבוס הרשמי, הרץ אימות סילבוס, הפק JSON, או השתמש בפרומפט התיקון במקרה של שגיאות.',
      copyResearchAndOpenGemini: 'העתקת פרומפט מחקר ופתיחת Gemini',
      copyVerificationPrompt: 'העתקת פרומפט אימות סילבוס',
      copyFormattingPromptShort: 'העתקת פרומפט עיצוב JSON',
      copyJsonFixPrompt: 'העתקת פרומפט תיקון JSON',
      editTemplatesLink: 'עריכת תבניות בהגדרות',
      showPromptFallback: 'הצגת טקסט להעתקה ידנית',
      hidePromptFallback: 'הסתרת טקסט הפרומפט',
      clipboardFallbackLabel: (label) => `טקסט לבחירה והעתקה — ${label} (Ctrl/Cmd+C):`,
      promptLabelResearch: 'פרומפט מחקר (כולל סכימה v1.1)',
      promptLabelVerification: 'פרומפט אימות סילבוס',
      promptLabelFormatting: 'פרומפט עיצוב JSON (כולל סכימה v1.1)',
      promptLabelJsonFix: 'פרומפט תיקון JSON (כולל בלוק העתקה)',
    },
    exams: {
      title: 'מבחנים',
      subtitle: 'תאריכים קלנדריים לפי שעון ישראל (Asia/Jerusalem). עצמאי מייבוא קורסים.',
      noExams: 'טרם הוזנו מבחנים. הוסף מועד א׳, מועד ב׳, בחני אמצע או בחנים.',
      moedBOptIn: 'ניגש למועד ב׳ (הצג בספירה לאחור)',
      moedBExcludedNote: 'מועד ב׳ מוסתר מהספירה לאחור עד לסימון מפורש.',
      markCompleted: 'סמן כהושלם',
      completed: 'הושלם',
      dateLabel: 'תאריך מבחן',
      timeLabel: 'שעה (אופציונלי)',
      typeLabel: 'סוג בחינה',
      courseLabel: 'קורס',
      customLabel: 'תווית מותאמת',
      israelTzNote: 'הספירה מחושבת לפי תאריך מקומי בישראל (Asia/Jerusalem).',
    },
    settings: {
      title: 'הגדרות וגיבויים',
      subtitle: 'שפה, התנהגות YouTube Premium, גיבויים ניידים ל-Google Drive וכלי סכימה v1.1.',
      languageSection: 'שפה וכיווניות',
      youtubeSection: 'הטמעת YouTube ו-Premium',
      youtubeStandard: 'הטמעת YouTube רגילה (www.youtube.com)',
      youtubeStandardHint:
        'מומלץ ל-YouTube Premium: משתמש בחיבור הדפדפן הקיים שלך היכן שנתמך. ב-iPad/iPhone Safari מומלץ לפתוח ב-YouTube לניגון מובטח ללא פרסומות.',
      youtubeNoCookie: 'הטמעה ללא עוגיות (youtube-nocookie.com)',
      youtubeNoCookieHint: 'אינה שולחת עוגיות דפדפן (YouTube Premium לא יחול בתוך הנגן המוטמע).',
      backupSection: 'גיבויים ניידים (Google Drive / מקומי)',
      backupHint:
        'ייצוא קובץ JSON מאומת יחיד הכולל את כל השנים, הסמסטרים, הקורסים, הנושאים, ההתקדמות והמבחנים. שמור ישירות לתיקיית "StudyOS-Backups" ב-Google Drive שלך (חינם בכל 4 המכשירים).',
      lastExport: 'ייצוא גיבוי אחרון',
      lastVerified: 'אימות קריאה אחרון',
      never: 'טרם בוצע',
      schemaSection: 'פורמט AI חיצוני (סכימה v1.1)',
      schemaHint: 'צור קורסים בחינם דרך שיחת ה-Gemini שלך ב-Google One עם הסכימה העדכנית.',
      demoSection: 'נתוני דוגמה',
      demoHint: 'הסרת קורסי הדוגמה המסומנים בלבד, מבלי לגעת בקורסים אמיתיים שיצרת או ייבאת.',
      versionSection: 'אפליקציה ואחסון',
      timezoneLabel: 'אזור זמן',
      unexportedChanges: (n) => `שינויים שטרם גובו: ${n}`,
      minimalExample: 'דוגמה מינימלית',
      completeExample: 'דוגמה מלאה',
      moduleExample: 'דוגמת מודול',
      topicCount: (n) => (n === 1 ? 'נושא 1' : `${n} נושאים`),
      promptTemplatesSection: 'תבניות פרומפטים ל-Gemini',
      promptTemplatesHint:
        'התאם אישית את פרומפט המחקר, אימות הסילבוס, עיצוב ה-JSON ותיקון ה-JSON. השינויים נשמרים מקומית ונכללים בגיבויים הניידים.',
      templateTabResearch: 'פרומפט מחקר',
      templateTabVerification: 'אימות סילבוס',
      templateTabFormatting: 'עיצוב JSON',
      templateTabJsonFix: 'תיקון JSON',
      templateStatusDefault: 'תבנית ברירת מחדל',
      templateStatusCustom: 'מותאם אישית',
      saveTemplate: 'שמירת תבנית',
      restoreDefault: 'שחזור ברירת מחדל',
      restoreAllDefaults: 'שחזור כל ברירות המחדל',
      schemaSyncNote:
        'סכימת הייבוא העדכנית (v1.1) ודוגמה תקינה מצורפות אוטומטית בעת ההעתקה כדי שהפרומפטים יישארו מסונכרנים עם עדכוני סכימה עתידיים.',
    },
    mastery: {
      0: 'לא נלמד',
      1: 'חלש',
      2: 'בתהליך',
      3: 'בטוח',
      4: 'שולט',
    },
    practice: {
      0: 'לא תורגל',
      1: 'ניסיתי',
      2: 'עם עזרה',
      3: 'פתרתי לבד',
    },
    examTypes: {
      moed_a: 'מועד א׳',
      moed_b: 'מועד ב׳',
      final: 'בחינה סופית',
      midterm: 'בוחן אמצע',
      quiz: 'בוחן',
      custom: 'מותאם אישית',
    },
    resourceKinds: {
      lecture: 'הרצאה',
      explanation: 'הסבר',
      visualization: 'המחשה',
      example: 'דוגמה פתורה',
      proof: 'הוכחה',
      revision: 'חזרה',
      website: 'אתר',
      pdf: 'PDF',
      textbook: 'ספר לימוד',
    },
  },
};
