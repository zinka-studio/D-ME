> **הערה להעברה:** המסמך נכתב מול הריפו הפרטי `zinka-instagram-follow-gate`, שיש לו מסד נתונים D1. ב-D-ME אין מסד נתונים והנתונים יושבים ב-Zernio, אז סעיפי הארכיטקטורה ומודל הנתונים (7-8) דורשים התאמה לפני מימוש.

# Ganti (גנטי) - סיכום שיחה והעברה לפרויקט

תאריך: 2026-12-08 · ענף: `claude/wonderful-volta-nnpovx` · PR טיוטה: https://github.com/zinka-studio/zinka-instagram-follow-gate/pull/2

## 1. הבקשה המקורית

הרחבה למערכת Zinka Automation Studio (Worker על Cloudflare + D1, מסך `/admin`):

- המערכת הופכת ל-**Ganti**, מלשון Gantt סושיאל.
- **המסך הראשי הוא לוח שנה** שמראה בכל יום מה יש ומה מתוזמן, ואפשר להוסיף ממנו תזמונים חדשים.
- אפשר לראות את כל התכנים שעולים או מאושרים, את הרעיונות שנאספו לסושיאל, את התכנים שרוצים להעלות ואת **התוכנית לחודש הקרוב**.
- הכול מחובר ל-Claude ול-Codex, כדי שיקבלו את מסד הנתונים ישירות. הכיוון שנבחר: MCP.
- בשלב הזה **סקיצה בלבד**. בסיום: צילומי מסך של כל המסכים לטלגרם. האפיון נעשה בסגנון superpowers. בלי שאלות למשתמש.

## 2. מה נעשה

1. נקראו הפרויקט, ה-README, ה-routes, הסכמה וה-UI הקיים. משם נגזרה שפת העיצוב.
2. נבנתה **סקיצה סטטית** עם 6 מסכים בתיקייה `sketches/ganti/`. כל הנתונים בה דוגמה.
3. נכתב **אפיון** מלא ב-`docs/superpowers/specs/2026-12-08-ganti-content-calendar-design.md`.
4. צולמו המסכים ב-Playwright בגודל 1440×900 ובצפיפות פיקסלים כפולה, ללא שגיאות קונסול וללא גלילה אופקית.
5. בוצע commit ו-push, ונפתח **PR טיוטה** מול `master`.
6. הצילומים נשלחו לשיחה.
7. **לא נשלח לטלגרם**: הוא לא מחובר ב-Composio. נוצר לינק חיבור, והוא פג אחרי 10 דקות. צריך ליצור חדש ולהכניס טוקן של בוט.
8. לא שונה קוד של המערכת שרצה, וה-D1 וה-Worker לא נגעו.

## 3. הנחות שנעשו

- "דימי" פורש כמסך האוטומציות הקיים של Zinka, ו-Ganti נבנה כהרחבה שלו באותו עיצוב. כדאי לאשר.
- שבוע שמתחיל ביום ראשון, אזור זמן `Asia/Jerusalem`.
- חמש עמודות תוכן לדוגמה: טיפים לעיצוב אתרים, פרויקטים ולקוחות, מאחורי הקלעים, אוטומציות ו-AI, הצעות ומכירה. ניתנות לעריכה.
- הפרסום עובר דרך **Zernio**, שכבר מחובר כ-MCP.
- המיקום הצפוי: `/ganti` על `automation.zinkadesigns.com`. הדומיין עדיין מחכה לגישה לאזור ב-Cloudflare.

## 4. מבנה הקבצים שנוספו

```
sketches/ganti/index.html            כניסה לסקיצה, פותחים ישירות בדפדפן
sketches/ganti/ganti.css             עיצוב
sketches/ganti/ganti.js              נתוני דוגמה ורינדור 6 המסכים (hash: #calendar, #library, ...)
sketches/ganti/screenshots/*.png     6 צילומי מסך
docs/superpowers/specs/2026-12-08-ganti-content-calendar-design.md   האפיון המלא
docs/GANTI_HANDOFF.md                המסמך הזה
```

## 5. המסכים

| # | מסך | מה יש בו |
|---|-----|----------|
| 01 | **לוח תוכן** (ראשי) | חודש, שבוע, רשימה. צ'יפים עם תמונה, שעה, סוג ומצב. פס נושא שבועי. פאנל ליום שנבחר. מגש של תכנים מאושרים בלי תאריך. הצעות של Claude. |
| 01b | **תזמון חדש** | מגירה: בחירת תוכן, כיתוב, תאריך ושעה, פלטפורמות, עמודת תוכן, אוטומציית DM מקושרת ושליחה ל-Zernio. |
| 02 | **ספריית תכנים** | קנבן לפי 6 שלבים, סינון לפי פורמט ויוצר, אישור והערות בשלב "ממתין לאישור". |
| 03 | **בנק רעיונות** | כרטיסים עם מקור, עמודה, פורמט ופוטנציאל, הוספה מהירה, "הפוך לתוכן". |
| 04 | **תוכנית החודש** | יעד, נפח ומוכנות, התקדמות לפי עמודות, תמהיל פורמטים, קצב שבועי, נושאים שבועיים, תאריכים חשובים, "פריסה ללוח". |
| 05 | **חיבור לסוכנים** | הגדרות MCP ל-Claude Code ול-Codex, לקוחות מחוברים, כלים, יומן פעולות. |

**מצבי תוכן:** רעיון, בהפקה, ממתין לאישור, מאושר, מתוזמן, פורסם (ובנוסף `failed` במודל הנתונים).

## 6. שפה עיצובית

נגזרה מהקיים: רקע `#fbfaf7`, משטחים `#f3f2ee` ו-`#ecebe6`, קווים `#deddd7`, דיו `#0d0d0c`, כתום `#f39832`, ירוק `#16ad55`, אדום `#c5392e`, כחול `#3358ff`, סגול `#7b4fe0`. פונט Talent FS מ-`public/fonts`, מספרי מסך ב-Arial Black, RTL מלא, רדיוס 10-12px, בלי גרדיאנטים בממשק (הגרדיאנטים בסקיצה הם תחליף לתמונות ממוזערות).

## 7. ארכיטקטורה מוצעת

```
Claude Code / Codex ──MCP (HTTP, Bearer)──┐
                                          ▼
Browser /ganti ──REST /api/ganti/*──►  Cloudflare Worker ──► D1
                                          └──► Zernio (פרסום + סנכרון ב-cron)
```

- אותו Worker ואותו D1 של האוטומציות, כדי שתזמון יוכל להיקשר לאוטומציית DM.
- REST ל-UI ו-MCP לסוכנים על שכבת שירות אחת.
- **סוכנים לא מאשרים ולא מפרסמים.** רק הבעלים מאשרת. רק `approved` עם תאריך עובר ל-Zernio. הכלל נאכף בשכבת השירות.
- אימות: מפתח נפרד לכל סוכן (נשמר כ-hash), עם scope ויכולת ביטול, ורישום ב-`activity_log`.

## 8. מודל נתונים (טיוטה ל-`migrations/0007_ganti.sql`)

טבלאות: `content_pillars`, `ideas`, `content_items`, `month_plans`, `activity_log`, `agent_tokens`. ה-DDL המלא באפיון, סעיף 4.

מעברי מצב: `idea → production → review → approved → scheduled → published`, עם `failed → approved`. סוכן יכול לנוע רק בתוך `idea`/`production`/`review`.

## 9. כלי MCP מוצעים

`calendar_list`, `content_list`, `content_get`, `content_upsert`, `content_set_status`, `schedule_create`, `ideas_list`, `idea_add`, `plan_get`, `plan_upsert`, `plan_spread`, `media_attach`, `activity_list`.

חיבור:

```bash
claude mcp add --transport http ganti https://automation.zinkadesigns.com/mcp \
  --header "Authorization: Bearer $GANTI_TOKEN"
```

```toml
# ~/.codex/config.toml
[mcp_servers.ganti]
url = "https://automation.zinkadesigns.com/mcp"
bearer_token_env_var = "GANTI_TOKEN"
```

(הכתובת עדיין לא פעילה. היא מותנית בחיבור הדומיין.)

## 10. שלבי ביצוע

1. **נתונים ו-MCP:** migration, שכבת שירות, REST, שרת MCP, טסטים.
2. **UI:** מסך `/ganti` לפי הסקיצה, וקישור מ-`/admin`.
3. **Zernio וטלגרם:** תזמון אמיתי, סנכרון סטטוס ומדדים, התראות.
4. **גרירה:** גרירה בלוח, תצוגות שבוע ורשימה, ייצוא PDF.

## 11. פתוח ומה לעשות הלאה

- [ ] לאשר את ההחלטות בסעיף 3 ואת השם Ganti.
- [ ] לחבר טלגרם ב-Composio (טוקן בוט) ולשלוח את 6 הצילומים.
- [ ] לחבר את האזור `zinkadesigns.com` ב-Cloudflare, כדי שכתובת ה-MCP תעבוד.
- [ ] להחליט אם להתחיל בשלב 1 (נתונים ו-MCP).
- [ ] לסקור ולמזג את PR #2.
- [ ] `npm test` לא רץ בסביבה הזו כי התלויות לא הותקנו (`vitest: not found`). צריך `npm install` לפני.

## 12. פרומפט להמשך בפרויקט

> קרא את `docs/superpowers/specs/2026-12-08-ganti-content-calendar-design.md` ואת `docs/GANTI_HANDOFF.md`, ופתח את `sketches/ganti/index.html`. התחל משלב 1: צור `migrations/0007_ganti.sql`, שכבת שירות ב-`src/ganti/`, נתיבי `/api/ganti/*` ושרת MCP ב-`/mcp`, עם בדיקות vitest. שמור על כלל: סוכן לא מאשר ולא מפרסם. אל תשנה את תהליכי ה-webhook והאוטומציות הקיימים.
