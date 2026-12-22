# Datenschutzerklärung für das EDU Lab

<!--
  Vorlage für Betreiber einer EDU-Lab-Instanz:
  Kopieren Sie diese Datei nach `config/privacy.md` (wird von Git ignoriert), passen Sie
  Verantwortlichen, Kontaktdaten, Domain (`lab.example.org`), Hosting-Standort, ggf.
  Datenschutzbeauftragten sowie zuständige Aufsichtsbehörde an Ihre Bereitstellung an und binden
  Sie die Datei im Web-Container unter `/usr/share/nginx/html/privacy.md` ein
  (siehe `docs/deployment.md`).
-->

## Das Wichtigste in Kürze (auch für Schülerinnen und Schüler)

- **Programmieren ohne Anmeldung:** Du kannst das EDU Lab sofort im Browser nutzen, ohne deinen Namen anzugeben oder ein Konto anzulegen. Dein Programm bleibt dann nur in deinem Browser, bis du den Tab schließt.
- **Keine Werbe- oder Tracking-Cookies:** Das EDU Lab schaltet keine Werbung und verfolgt dich nicht durch das Internet. Ein Cookie wird nur gesetzt, wenn du dich selbst in ein Konto oder eine Gruppe anmeldest oder einen Netzwerk-Roboter koppelst.
- **Eigenes Konto & Schutz unter 16 Jahren:** Für ein eigenes Konto brauchst du nur einen ausgedachten Benutzernamen und ein Passwort – keinen echten Namen. Eine E-Mail-Adresse ist freiwillig und nur nötig, falls du dein Passwort einmal vergisst. Wenn du **unter 16 Jahre alt** bist, gibst du dafür nicht deine eigene, sondern die **E-Mail-Adresse deiner Eltern** an, die sie zuerst per Link bestätigen müssen.
- **Gruppen in der Schule:** Wenn deine Lehrkraft eine Gruppe anlegt, bekommst du eine Anmeldekarte mit einem Gruppencode, einem Spitznamen und vier Bildern als Passwort. Du brauchst dafür keine E-Mail-Adresse. Deine Lehrkraft kann die Programme sehen, die du innerhalb der Gruppe speicherst.
- **KI-Chat „Eddi“:** Eddi ist ein Computerprogramm (Künstliche Intelligenz), kein Mensch, und kann Fehler machen. Verrate im Chat niemals persönliche Daten wie deinen echten Namen, deine Adresse, deine Telefonnummer oder deine Schule. Deine Unterhaltungen mit Eddi werden auf dem EDU-Lab-Server nicht gespeichert.
- **Deine Rechte & Löschen:** Einzelne Programme oder ein eigenes Benutzerkonto kannst du jederzeit selbst in deinem Profil löschen. Bei Fragen zum Datenschutz können du oder deine Eltern jederzeit eine E-Mail an datenschutz@example.org schreiben.

---

Das **EDU Lab** ist eine Online-Programmier- und Simulationsumgebung für Bildungsroboter.

Im Rahmen der Nutzung dieser Webseite werden personenbezogene Daten von Ihnen durch den Verantwortlichen verarbeitet und nur für die Dauer gespeichert, die zur Erfüllung der festgelegten Zwecke und etwaiger gesetzlicher Verpflichtungen erforderlich ist. Im Folgenden informieren wir Sie darüber, um welche Daten es sich dabei handelt, auf welche Weise und auf welcher Rechtsgrundlage sie verarbeitet werden und welche Rechte Ihnen diesbezüglich zustehen.

Personenbezogene Daten sind gemäß Art. 4 Nr. 1 Datenschutz-Grundverordnung (DSGVO) alle Informationen, die sich auf eine identifizierte oder identifizierbare natürliche Person beziehen.

## 1. Geltungsbereich

Diese Datenschutzerklärung gilt für die Webanwendung **EDU Lab** unter https://lab.example.org/ einschließlich aller darunter im Browser bereitgestellten Funktionen (insbesondere Programmierumgebung, Simulation, Cloud-Programmspeicherung, Gruppenverwaltung und KI-Lernhilfe).

## 2. Name und Kontaktdaten des Verantwortlichen

Verantwortlicher im Sinne von Art. 4 Nr. 7 DSGVO:

[Vor- und Nachname bzw. Organisation]  
[Straße und Hausnummer]  
[PLZ Ort]  
[Land]  
(im Folgenden „Verantwortlicher“ oder „wir“)

E-Mail: datenschutz@example.org  
Telefon: [Telefonnummer]

[Ggf. Kontaktdaten des/der Datenschutzbeauftragten ergänzen oder begründen, weshalb nach Art. 37 DSGVO / § 38 BDSG keine Benennung erforderlich ist.]

## 3. Verarbeitung personenbezogener Daten, Zwecke, Rechtsgrundlagen und Speicherdauer

### a) Beim Besuch der Webseite und Nutzung ohne Benutzerkonto

#### Webserver-Protokolldateien (Access-Logs)

Sie können das EDU Lab aufrufen und vollständig zum Programmieren und Simulieren nutzen, ohne Angaben zu Ihrer Identität machen zu müssen. Beim Aufruf sendet der auf Ihrem Endgerät eingesetzte Browser technisch bedingt automatisch Verbindungsdaten an den Webserver. Hierzu gehören:

- die IP-Adresse Ihres anfragenden Endgeräts,
- Datum und Uhrzeit des Zugriffs,
- Methode, Pfad der angeforderten Ressource, HTTP-Statuscode und übertragene Datenmenge,
- die zuvor besuchte Adresse innerhalb derselben Domain (`Referer`) sowie
- Angaben zu Browsertyp/-version und Betriebssystem (`User-Agent`).

Diese Angaben werden temporär in Server-Logfiles gespeichert und nach **7 Tagen** automatisch gelöscht. Die Verarbeitung erfolgt zu technischen und administrativen Zwecken des Verbindungsaufaus und der Betriebsstabilität, um die Sicherheit und Funktionsfähigkeit des Webangebots zu gewährleisten und rechtswidrige Angriffe (z. B. Überlastungs- oder Einbruchsversuche) abwehren zu können. Rechtsgrundlage ist **Art. 6 Abs. 1 S. 1 lit. f DSGVO**; das berechtigte Interesse folgt aus den genannten Sicherheits- und Betriebserfordernissen. Unmittelbare Rückschlüsse auf Ihre Person ziehen wir aus den Logfiles nicht.

#### Missbrauchs- und Ratenbegrenzung im Arbeitsspeicher (Rate Limiting)

Zum Schutz vor automatisierten Passwort-Probierangriffen (Brute Force), Spam-E-Mails und einer Überlastung von Rechenressourcen (z. B. Kompilier- und KI-Anfragen) begrenzt der Anwendungsserver die Anzahl von Anfragen pro Zeitfenster. Hierfür wird die IPv4-Adresse (sowie das `/24`-Teilnetz) bzw. das IPv6-Präfix (`/64` sowie `/48`) ausschließlich flüchtig im Arbeitsspeicher mittels eines kryptografischen Prüfwerts (`HMAC-SHA256`) unter Verwendung eines täglich neu erzeugten Zufallsschlüssels gezählt. Die Zählerstände verfallen nach spätestens **1 Stunde** (bzw. vollständig beim täglichen Schlüsselwechsel) und werden niemals auf Festplatte oder in der Datenbank gespeichert; die Grenzwerte sind so bemessen, dass Schulklassen hinter einer gemeinsamen Schul-IP-Adresse nicht beeinträchtigt werden. Rechtsgrundlage ist **Art. 6 Abs. 1 S. 1 lit. f DSGVO** (berechtigtes Interesse an IT-Sicherheit und Missbrauchsabwehr).

#### Kompilierung und Programm-Import ohne Speicherung

Solange Sie nicht angemeldet sind, verbleibt Ihr aktuelles Programm ausschließlich im Arbeitsspeicher Ihres Browsers. Lediglich wenn Sie für bestimmte Mikrocontroller- oder Roboterplattformen (z. B. C++-basierte Systeme oder MicroPython-Abbilder) die Übersetzung starten oder eine ältere XML-Programmdatei importieren, werden Programmstruktur und Roboterkonfiguration kurzzeitig an den Server übermittelt, dort ausschließlich zur unmittelbaren Erzeugung des Übersetzungsergebnisses verarbeitet und sofort im Anschluss verworfen.

#### Teilen-Links (`#share=…`)

Wenn Sie über die Teilen-Funktion einen Link zu Ihrem Programm erzeugen, werden Programm, Roboterkonfiguration und Simulationsstart direkt in Ihrem Browser komprimiert und in das sogenannte URL-Fragment (den Teil der Adresse hinter dem Zeichen `#`) codiert. Da Browser URL-Fragmente technisch nicht an den Webserver übertragen, werden beim Erstellen und Öffnen solcher Teilen-Links keine Programminhalte auf dem Server gespeichert.

### b) Beim Anlegen und Nutzen eines eigenen Benutzerkontos (inkl. Minderjährigenschutz)

Auf unserer Webseite besteht die freiwillige Möglichkeit, ein eigenes Benutzerkonto anzulegen, um Programme und Roboterkonfigurationen geräteübergreifend im EDU Lab zu speichern und wieder aufzurufen.

#### Kontodaten

Bei der Einrichtung eines eigenen Benutzerkontos erheben wir keinen Klarnamen. Erforderlich sind lediglich:

- ein selbstgewählter, pseudonymer **Benutzername**,
- ein selbstgewähltes **Passwort** (das ausschließlich kryptografisch geschützt gespeichert wird und im Klartext nicht wiederherstellbar ist) sowie
- die Angabe per Auswahlfeld, ob Sie **16 Jahre oder älter** sind.

Ergänzend speichert das System den Zeitpunkt der Kontoerstellung, den Zeitpunkt der letzten Anmeldung, tagesgenau das Datum der letzten aktiven Nutzung sowie die zuletzt verwendete Oberflächensprache (für Erinnerungs-E-Mails), um dauerhaft ungenutzte Konten nach Ablauf der unten genannten Inaktivitätsfrist bereinigen zu können.

#### Freiwillige E-Mail-Adresse und besonderer Schutz Minderjähriger unter 16 Jahren

Ein Benutzerkonto kann vollständig ohne E-Mail-Adresse genutzt werden; ohne bestätigte E-Mail-Adresse ist es jedoch technisch nicht möglich, ein vergessenes Passwort zurückzusetzen. Für die freiwillige Angabe einer E-Mail-Adresse gilt abhängig vom Alter Folgendes:

- **Nutzerinnen und Nutzer ab 16 Jahren:** Wenn Sie bestätigen, 16 Jahre oder älter zu sein, können Sie freiwillig Ihre eigene E-Mail-Adresse hinterlegen. Sie erhalten einen Bestätigungslink (Double-Opt-In, gültig für **48 Stunden**). Nach Bestätigung dient die Adresse ausschließlich dem Versand angeforderter Codes/Links zum Zurücksetzen eines vergessenen Passworts sowie der Berechtigung, Gruppen für Klassen oder Kurse anzulegen (Ziffer 3c) und Erinnerungshinweise vor einer Inaktivitätslöschung zu erhalten.
- **Minderjährige unter 16 Jahren:** Wird nicht bestätigt, dass die nutzende Person mindestens 16 Jahre alt ist, fragt das Formular ausdrücklich **nicht** nach einer E-Mail-Adresse des Kindes, sondern ausschließlich nach der **freiwilligen E-Mail-Adresse eines Elternteils bzw. Sorgeberechtigten**. An diese Adresse versenden wir eine gesonderte Informations- und Bestätigungs-E-Mail für Eltern, die den angelegten Benutzernamen, die gespeicherten Daten und den Verwendungszweck erläutert. Erst wenn ein Elternteil die Adresse über die Bestätigungsseite aktiv freigibt, ist die Einwilligung erteilt und die Adresse wird ausschließlich für vom Konto angeforderte Passwort-Zurücksetzungscodes sowie etwaige Inaktivitätshinweise genutzt. Mit Konten von Personen unter 16 Jahren können keine Gruppen angelegt werden. Bestätigt die nutzende Person nach Vollendung des 16. Lebensjahres später im Profil ihr Alter (unter Eingabe des aktuellen Passworts), erlischt eine zuvor gespeicherte Eltern-Bestätigung automatisch und eine eigene E-Mail-Adresse muss neu bestätigt werden.
- **Automatische Löschung unbestätigter E-Mail-Adressen:** Wird ein Bestätigungslink nicht innerhalb von **48 Stunden** bestätigt, wird die unbestätigte E-Mail-Adresse automatisch aus der Datenbank gelöscht; ohne Bestätigung werden keinerlei Passwort-Codes an die Adresse versandt. Angeforderte Codes und Links zum Zurücksetzen des Passworts werden ebenfalls nicht im Klartext, sondern nur kryptografisch geschützt gespeichert und verfallen nach **1 Stunde**.

#### Gespeicherte Programme, Versionsverlauf und Konfigurationen

Wenn Sie angemeldet Programme oder Roboterkonfigurationen speichern, verarbeiten wir den gewählten Namen, die Roboterplattform, den automatisch zwischengespeicherten aktuellen Arbeitsstand (_Autosave_), die gespeicherten Roboterkonfigurationen sowie eine **Versionshistorie** Ihres Programms (automatisch angelegt bei geänderten Simulations- oder Roboterstarts sowie beim manuellen Speichern oder Wiederherstellen eines Versionsstands, jeweils einschließlich Zeitstempel und Simulationsanordnung). Um Speicherplatz zu schonen, werden inhaltlich identische Programm- und Konfigurationsstände serverseitig zusammengefasst (Deduplizierung).

#### Rechtsgrundlagen

Die Verarbeitung der Kontodaten sowie Ihrer gespeicherten Programme, Versionen und Konfigurationen erfolgt auf Ihre Anfrage hin zur Durchführung des unentgeltlichen Nutzungsverhältnisses gemäß **Art. 6 Abs. 1 S. 1 lit. b DSGVO**. Die Speicherung und Nutzung der Eltern-E-Mail-Adresse bei Konten von Minderjährigen unter 16 Jahren beruht auf der über den Bestätigungslink erklärten **Einwilligung der Sorgeberechtigten gemäß Art. 6 Abs. 1 S. 1 lit. a i. V. m. Art. 8 Abs. 1 DSGVO** (der einmalige Versand der Bestätigungsanfrage zur Einholung dieser Bestätigung auf Art. 6 Abs. 1 S. 1 lit. f DSGVO).

#### Speicherdauer, Selbstlöschung und Inaktivitätsregel

In Ihrem Benutzerkonto können Sie Ihre gespeicherten Daten jederzeit einsehen, Programme (einschließlich ihrer gesamten Versionshistorie) und Konfigurationen umbenennen oder löschen, Ihre E-Mail-Adresse und Ihr Passwort ändern sowie **Ihr gesamtes Benutzerkonto jederzeit selbst löschen** (lediglich der gewählte Benutzername selbst ist während des Bestehens des Kontos nicht änderbar, wird bei einer Kontolöschung jedoch vollständig entfernt).

Darüber hinaus werden Benutzerkonten, die **36 Monate** lang nicht genutzt wurden, einschließlich aller zugehörigen Programme, Versionen, Konfigurationen sowie etwaig angelegter Gruppen samt deren Mitgliedern automatisch gelöscht. Ist im Konto eine bestätigte E-Mail-Adresse hinterlegt, erhalten Sie **30 Tage** und erneut **7 Tage** vor Ablauf eine Erinnerungs-E-Mail, sodass eine kurze Anmeldung genügt, um das Konto zu behalten. Nach erfolgter Löschung erhalten Sie eine abschließende Bestätigungs-E-Mail.

Nach dem Löschen von Programmen oder Konten werden nicht mehr referenzierte Programminhalte durch einen täglichen Bereinigungslauf innerhalb von ca. **24 bis 48 Stunden** aus der Datenbank entfernt. In rotierenden Datenbanksicherungen (Backups) noch enthaltene Daten werden nach **14 Tagen** automatisch überschrieben, sofern keine zwingenden gesetzlichen Aufbewahrungspflichten nach Art. 6 Abs. 1 S. 1 lit. c DSGVO entgegenstehen.

### c) Bei Nutzung von Gruppen (Schulklassen, Kurse und Arbeitsgemeinschaften)

Nutzerinnen und Nutzer ab 16 Jahren mit bestätigter eigener E-Mail-Adresse (z. B. Lehrkräfte oder Kursleitungen) können im EDU Lab **Gruppen** einrichten, damit Schülerinnen, Schüler oder Kursteilnehmende Programme speichern und Vorlagen nutzen können, ohne ein eigenes Konto mit E-Mail-Adresse anlegen zu müssen.

#### Verarbeitete Daten bei Gruppenmitgliedern

Für eine Gruppe werden der Gruppenname, optional eine voreingestellte Roboterplattform und ein zufällig erzeugter 6-stelliger **Gruppencode** (z. B. `ABC-123`) gespeichert (ein einmal vergebener Gruppencode bleibt auch nach Löschung der Gruppe ohne Personenbezug als verbraucht vermerkt, damit gedruckte Altkarten niemals einer neuen Gruppe zugeordnet werden). Für die einzelnen Gruppenmitglieder werden **keine E-Mail-Adressen und keine Klarnamen** erhoben, sondern ausschließlich:

- ein von der gruppenleitenden Person vergebener **Spitzname bzw. ein Pseudonym** (bis zu 30 Zeichen),
- ein automatisch erzeugtes **Bilderpasswort** aus vier Symbolen (verschlüsselt gespeichert),
- der Zeitpunkt der letzten Anmeldung bzw. des letzten Nutzungstags sowie
- die vom Gruppenmitglied gespeicherten Programme (einschließlich Versionsverlauf) und Roboterkonfigurationen.

Die druckbaren Anmeldekarten (mit Gruppencode, Spitzname, vier Bildern und einem QR-Code für den Anmeldelink) werden direkt lokal im Browser der gruppenleitenden Person erzeugt.

#### Hinweis zur pseudonymen Nutzung im Bildungskontext

Gruppenleitende Personen sind gehalten, für Gruppenmitglieder ausschließlich **Pseudonyme bzw. nicht identifizierende Spitznamen** zu verwenden, sodass für den Betreiber des EDU Lab zu keinem Zeitpunkt ein Rückschluss auf die Identität realer Schülerinnen und Schüler möglich ist (Art. 11 DSGVO). Die Beachtung etwaiger für Schulen oder Bildungseinrichtungen geltender dienst- oder schuldatenschutzrechtlicher Vorgaben obliegt der jeweiligen gruppenleitenden Person bzw. Einrichtung.

#### Einsichts- und Verwaltungsrechte innerhalb der Gruppe

Bitte beachten Sie: Die Person, die eine Gruppe angelegt hat (z. B. Ihre Lehrkraft), kann die Spitznamen und den Zeitpunkt der letzten Anmeldung der Gruppenmitglieder sowie die innerhalb der Gruppe gespeicherten Programme einsehen (und als eigene ungespeicherte Arbeitskopie öffnen), Vorlagen mit der Gruppe teilen, Bilderpasswörter zurücksetzen sowie einzelne Mitglieder oder die gesamte Gruppe jederzeit löschen. Beim Entfernen eines Mitglieds oder beim Löschen der Gruppe werden das Mitgliedskonto und sämtliche darin gespeicherten Programme und Versionen automatisch gelöscht (ebenso bei Löschung oder 36-monatiger Inaktivität des Kontos der gruppenleitenden Person). Gruppenmitglieder selbst können ihr Konto nicht eigenständig löschen, sondern wenden sich hierzu an ihre gruppenleitende Person oder an den Verantwortlichen.

#### Rechtsgrundlagen

Rechtsgrundlage ist **Art. 6 Abs. 1 S. 1 lit. b DSGVO** (Bereitstellung der Gruppenfunktionen im Rahmen des Nutzungsverhältnisses) sowie **Art. 6 Abs. 1 S. 1 lit. f DSGVO** (berechtigtes Interesse an einer besonders datensparsamen, altersgerechten Arbeitsumgebung für Unterricht und Kurse ohne Erhebung von Schüler-E-Mail-Adressen).

### d) Bei Nutzung der KI-Lernhilfe „Eddi“ (KI-Chat)

Im rechten Seitenbereich bietet das EDU Lab optional den KI-Chat **„Eddi“** an, der Fragen zur Programmierung, zur Fehlersuche im eigenen Roboterprogramm und zur Bedienung des EDU Lab beantwortet. Die Nutzung des Chats ist vollständig freiwillig; das gesamte EDU Lab funktioniert ohne Einschränkung auch ohne den Chat.

#### KI-Transparenz- und Datenschutzhinweis (Art. 50 Abs. 1 KI-VO, Art. 12 DSGVO)

Vor dem ersten Öffnen des Chats in einem Browser-Tab informiert ein altersgerechter Hinweis darüber, dass ein Computerprogramm auf Basis Künstlicher Intelligenz (kein Mensch) antwortet, Antworten Fehler enthalten können und **niemals persönliche Daten** (wie echter Name, Adresse, Telefonnummer oder Name der Schule) in den Chat eingegeben werden dürfen. Erst nach aktiver Bestätigung dieses Hinweises kann eine Nachricht gesendet werden.

#### Welche Daten bei einer Chatanfrage verarbeitet werden

Wenn Sie aktiv eine Nachricht an Eddi absenden, übermittelt Ihr Browser an den EDU-Lab-Server:

- Ihre eingegebene Frage (begrenzt auf maximal 500 Zeichen) sowie die letzten vorangegangenen Gesprächsschritte desselben Browser-Tabs innerhalb eines begrenzten Textumfangs (der Gesprächsverlauf existiert ausschließlich im flüchtigen Arbeitsspeicher Ihres Browsers und wird beim Neuladen der Seite, beim Schließen des Tabs oder über „Neuer Chat“ gelöscht),
- die aktuell gewählte Roboterplattform, Hardwarekonfiguration, aktiven Erweiterungen und Oberflächensprache,
- die aktiven Programmblöcke Ihres aktuellen Arbeitsbereichs in einer vereinfachten Textdarstellung (Blockkommentare sowie lose oder deaktivierte Blöcke werden nicht mitgesendet; freie Textfelder in Blöcken werden auf maximal 60 Zeichen gekürzt) sowie
- eine zufällige, nur für den aktuellen Browser-Tab gültige Sitzungskennung zur Ratenbegrenzung.

#### Schutzmaßnahmen insbesondere für Minderjährige

- **Automatische Warnung und Schwärzung von Kontaktdaten:** Erkennt der Browser in Ihrer Eingabe Muster, die auf eine E-Mail-Adresse, Telefonnummer oder Straßenanschrift hindeuten, warnt er vor dem Absenden. Unabhängig davon ersetzt der EDU-Lab-Server solche erkannten Muster in Nachrichten und Gesprächsverlauf automatisch durch neutrale Platzhalter, bevor die Anfrage das KI-Modell erreicht. _(Hinweis: Frei formulierte Angaben ohne festes Muster – etwa ein einzelner Vorname im Fließtext – lassen sich technisch nicht in jedem Fall automatisch erkennen; beachten Sie daher bitte stets den Hinweis, keine persönlichen Angaben einzutippen.)_
- **Keine Speicherung von Chatverläufen:** Der EDU-Lab-Server speichert weder Ihre Fragen noch die Antworten des KI-Modells in einer Datenbank.
- **Keine Übermittlung von Nutzer-IP oder Kontodaten an das KI-Modell:** Weder die IP-Adresse Ihres Endgeräts noch Ihr Benutzername, Ihre Konto-ID, Ihr Alter oder eine E-Mail-Adresse werden an den KI-Dienstleister weitergegeben; der Modellaufruf erfolgt ausschließlich serverseitig durch den EDU-Lab-Server.
- **Anonyme Antwortbewertung:** Wenn Sie eine Antwort freiwillig mit „Hilfreich“ oder „Nicht hilfreich“ bewerten, wird lediglich eine kurzlebige Einmal-Kennung (`answerId`, maximal **5 Minuten** im Arbeitsspeicher des Servers ohne Nachrichtentext und ohne Nutzer- oder IP-Bezug) eingelöst, um anonyme Tagessummen (Ziffer 3e) zu erhöhen.

#### Einsatz eines EU-KI-Auftragsverarbeiters

Zur Erzeugung der Antwort leitet der EDU-Lab-Server die bereinigte Anfrage verschlüsselt an einen externen **KI-Inferenzdienstleister mit Sitz und ausschließlicher Serververarbeitung innerhalb der Europäischen Union** weiter, mit dem ein **Auftragsverarbeitungsvertrag gemäß Art. 28 DSGVO** besteht. Der Dienstleister (einschließlich seiner ausschließlich in der EU betriebenen Rechenzentrums-Unterauftragsverarbeiter) ist vertraglich zur Vertraulichkeit verpflichtet, verarbeitet die übermittelten Ein- und Ausgaben ausschließlich weisungsgebunden zur Beantwortung Ihrer Anfrage ohne dauerhafte Speicherung von Gesprächsinhalten (allenfalls kurzlebige, automatisch gelöschte technische Betriebs- oder Missbrauchsschutzprotokolle auf Ebene einzelner EU-Infrastrukturpartner) und darf die Daten **nicht zum Training oder zur Weiterentwicklung von KI-Modellen** oder zu sonstigen eigenen Zwecken verwenden.

#### Inhaltsfreie Betriebsprotokolle des Chats

Zur Einhaltung des monatlichen Kosten- und Token-Budgets, zur Fehleranalyse und zur Missbrauchserkennung protokolliert der EDU-Lab-Server je Chatanfrage ausschließlich inhaltsfreie technische Metadaten (Zeitpunkt und Antwortdauer, Ergebnisstatus, verwendetes Modell und Prompt-Version, einen verkürzten Hashwert der flüchtigen Tab-Sitzung sowie Token-Zähler und Token-Kosten – **niemals Nachrichtentexte, Programminhalte oder IP-Adressen**). Diese nicht auf identifizierbare Personen rückführbaren Betriebs- und Kostenmetadaten werden für Auswertungs- und Nachweiszwecke bis zu **5 Jahre** aufbewahrt.

#### Rechtsgrundlage

Die Verarbeitung zur Bereitstellung der KI-Lernhilfe sowie zur zugehörigen Raten- und Budgetbegrenzung erfolgt auf Grundlage von **Art. 6 Abs. 1 S. 1 lit. f DSGVO**. Das berechtigte Interesse liegt darin, Lernenden – insbesondere auch im Unterricht ohne Registrierungszwang – eine unmittelbare, didaktische Hilfestellung bei Programmierproblemen anzubieten und den Dienst vor Missbrauch und Kostenüberschreitungen zu schützen. Den schutzwürdigen Interessen insbesondere minderjähriger Nutzerinnen und Nutzer wird durch strenge Datenminimierung (keine Verlaufsspeicherung im EDU Lab, automatische Kontaktdaten-Filterung, Weglassen von Nutzer-IP und Kontokennungen, strenge Zweckbindung und vertragliches Trainingsverbot innerhalb der EU) sowie durch die vollständige Freiwilligkeit der Funktion Rechnung getragen.

### e) Anonyme serverseitige Nutzungsstatistiken (Tagessummen)

Um die Zuverlässigkeit des EDU Lab zu überwachen, Fehler bei einzelnen Roboterplattformen oder Compilern zu erkennen und das Bildungsangebot bedarfsgerecht weiterzuentwickeln, führt der Server rein **anonyme Tagessummen**. Es werden hierfür **keine** Analyse- oder Tracking-Skripte im Browser ausgeführt, **keine** Cookies oder lokalen Kennungen gesetzt und **keine** zusätzlichen Statistik-Anfragen vom Endgerät gesendet (§ 25 TDDDG wird nicht berührt).

Bei regulären Funktionsanfragen der Anwendung (z. B. beim Laden der Oberfläche, beim Übersetzen eines Programms, bei allgemeinen Konto-/Gruppenaktionen oder bei Chatanfragen) wertet der Server lediglich flüchtig im Arbeitsspeicher aus den ohnehin übermittelten Verbindungsdaten Folgendes aus:

- den **2-Buchstaben-Ländercode** anhand einer lokal auf dem EDU-Lab-Server gespeicherten Offline-GeoIP-Datenbank (ohne Anfrage an externe Dienste) sowie
- die grobe **Browser- und Betriebssystemfamilie** (z. B. Firefox, Chrome; Windows, Linux, Android, iPadOS) und eine Kennzeichnung automatisierter Bots anhand des `User-Agent`-Headers.

Die IP-Adresse und der `User-Agent`-String werden für die Statistik **sofort nach dieser Zuordnung verworfen und niemals gespeichert**. In der Datenbank werden ausschließlich aggregierte **Tagessummen** hochgezählt (Aufrufe nach Einstiegsart, Sprache, Anmeldeart, Roboterplattform, Standard-Preset, Toolbox-Stufe, Land, Browser- und Betriebssystemfamilie; Kompilier-Versuche, -Ergebnisarten, -Dauern und konfigurierte Hardware-Bauteiltypen; Gesamtzahlen allgemeiner Systemereignisse wie Registrierungen, Anmeldungen oder Programmspeicherungen ohne Kontobezug sowie aggregierte Token-, Fehler- und Bewertungszähler des KI-Chats). Aus diesen Tagessummen lassen sich weder einzelne Personen noch Sitzungen oder Benutzerkonten rekonstruieren.

Rechtsgrundlage für die flüchtige serverseitige Auswertung der Verbindungsheader zur Bildung der anonymen Aggregate ist **Art. 6 Abs. 1 S. 1 lit. f DSGVO** (berechtigtes Interesse an Betriebssicherheit, Fehlerdiagnose und Weiterentwicklung des Angebots). Da die gespeicherten Tagessummen keinerlei Personenbezug aufweisen, können sie zeitlich unbegrenzt aufbewahrt werden.

### f) Verbindung zu physischen Robotern (Browser-Schnittstellen und Netzwerk-Kopplung)

#### Lokale Browser-Schnittstellen (WebUSB, WebHID, WebSerial, WebBluetooth, WebAudio)

Um Programme direkt aus dem Browser auf unterstützte Mikrocontroller und Roboter zu übertragen oder Ausgaben des Roboters im seriellen Monitor anzuzeigen, nutzt das EDU Lab – ausschließlich nach Ihrer aktiven Auswahl des Geräts im Berechtigungsdialog Ihres Browsers – standardisierte lokale Web-Schnittstellen (WebUSB, WebHID, WebSerial, WebBluetooth sowie akustische Signalausgabe über WebAudio bzw. lokale Datei-Downloads). Diese Datenübertragung erfolgt **ausschließlich lokal zwischen Ihrem Browser und dem Roboter**; es werden dabei keine Geräte-Seriennummern, Bluetooth-Adressen, Ausgaben des seriellen Monitors oder Standortdaten an den EDU-Lab-Server gesendet. Ein Zugriff der Webseite auf Kamera, Mikrofon oder Standortbestimmung (Geolocation) Ihres Endgeräts ist serverseitig per `Permissions-Policy`-Header ausgeschlossen.

#### Servergestützte Kopplung bei Netzwerk-Robotern

Einzelne Roboterplattformen, die sich über eine eigene Netzwerkverbindung mit dem EDU-Lab-Server verbinden (z. B. `ev3dev`), nutzen ein Kopplungsverfahren mittels eines auf dem Roboter angezeigten Zufalls-Tokens (`/rest/pushcmd`, `/rest/download`). Nach Eingabe des Tokens im Browser hält der Server für die Dauer der Verbindung den Token, den Robotertyp und Firmwarenamen, den auf dem Roboter eingestellten Gerätenamen, den Batteriestatus, den letzten Programm-Rückgabewert sowie kurzzeitig das zum Abruf bereitgestellte Kompilat **ausschließlich flüchtig im Arbeitsspeicher** vor und löscht diese Angaben beim Trennen der Verbindung bzw. nach Ablauf der Sitzung (Rechtsgrundlage: **Art. 6 Abs. 1 S. 1 lit. b** bzw. **lit. f DSGVO**).

## 4. Empfänger, Hosting und Ausschluss von Drittlandübermittlungen

Eine Nutzung Ihrer personenbezogenen Daten erfolgt ausschließlich zu den in dieser Datenschutzerklärung genannten Zwecken und in dem hierfür erforderlichen Umfang. Empfänger bzw. Kategorien von Empfängern sind:

- **Hosting-Infrastruktur und E-Mail-Versand:** Das gesamte EDU Lab (Webserver, Anwendungsserver, Datenbank, isolierte Compiler-Container sowie der ausgehende SMTP-Mailserver für Bestätigungs-, Erinnerungs- und Passwort-Reset-E-Mails) wird auf einem Server in einem Rechenzentrum innerhalb der **Europäischen Union / des EWR** (z. B. Deutschland) betrieben. Der Infrastruktur-/Hosting-Anbieter wird im Rahmen einer Auftragsverarbeitung gemäß **Art. 28 DSGVO** tätig.
- **KI-Inferenzdienstleister in der Europäischen Union:** Nur sofern Sie aktiv Nachrichten an den KI-Chat „Eddi“ senden, erhält der unter Ziffer 3d beschriebene EU-KI-Auftragsverarbeiter (**Art. 28 DSGVO**) die um erkannte Kontaktdaten bereinigte Anfrage ohne Ihre IP-Adresse und ohne Kontodaten ausschließlich zur weisungsgebundenen Antworterzeugung ohne Verwendung für Modelltraining.
- **Gruppenleitende Personen (z. B. Lehrkräfte):** Sofern Sie sich als Mitglied einer Gruppe (Ziffer 3c) anmelden, hat die Person, die diese Gruppe angelegt hat, Einsicht in Ihren Gruppenspitznamen, Ihren letzten Anmeldezeitpunkt und Ihre in der Gruppe gespeicherten Programme.
- **Gesetzliche Verpflichtungen:** Eine sonstige Weitergabe an Dritte oder Behörden erfolgt nur, wenn dies gemäß **Art. 6 Abs. 1 S. 1 lit. b DSGVO** zur Durchführung des Nutzungsverhältnisses erforderlich ist oder hierfür gemäß **Art. 6 Abs. 1 S. 1 lit. c DSGVO** eine gesetzliche Verpflichtung besteht.

### Vollständiges Self-Hosting und kein Drittlandtransfer

Alle Schriftarten, Symbole, Grafiken, Audiodateien, Stylesheets und Skripte des EDU Lab werden direkt vom eigenen Server ausgeliefert; Ihr Browser lädt beim Besuch keine Ressourcen von externen Drittservern oder Content-Delivery-Networks nach. Eine Übermittlung personenbezogener Daten an ein Drittland außerhalb der Europäischen Union bzw. des Europäischen Wirtschaftsraums (EWR) oder an eine internationale Organisation findet nicht statt.

## 5. Cookies, Local Storage und Session Storage (§ 25 TDDDG)

Wir setzen im EDU Lab **keine Tracking-, Analyse- oder Werbe-Cookies** ein. Wenn Sie unsere Webseite besuchen, programmieren oder simulieren, ohne sich anzumelden oder Sonderfunktionen zu aktivieren, wird **überhaupt kein Cookie** auf Ihrem Endgerät gespeichert. Ein Cookie-Einwilligungsbanner ist daher nicht erforderlich.

Ausschließlich dann, wenn Sie gezielt eine Funktion nutzen, die technisch eine Zustands- oder Sitzungsspeicherung in Ihrem Browser benötigt, werden die folgenden unbedingt erforderlichen Einträge gemäß **§ 25 Abs. 2 Nr. 2 TDDDG** (sowie, soweit ein Personenbezug besteht, Art. 6 Abs. 1 S. 1 lit. b bzw. lit. f DSGVO) verwendet:

| Art / Speicherort                                    | Name / Schlüssel                                                                 | Wann wird gespeichert?                                                        | Zweck                                                                                                                                                      | Speicherdauer / Löschung                                                                                                                                                                                                                                                                                                                                                                  |
| :--------------------------------------------------- | :------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cookie (`HttpOnly; Secure; SameSite=Lax; Path=/`)    | `__Host-edu_session` _(bzw. `edu_session` in lokalen Testumgebungen ohne HTTPS)_ | Nur bei Anmeldung oder Registrierung in einem eigenen Konto oder einer Gruppe | Hält Ihre aktive Anmeldesitzung aufrecht (enthält nur ein Zufallstoken; der Server speichert lediglich dessen `SHA-256`-Hash)                              | • **Gruppe:** Sitzungscookie bis zum Schließen des Browsers (serverseitig max. 2 Std.)<br>• **Konto ohne „Angemeldet bleiben“:** Sitzungscookie bis zum Schließen des Browsers (serverseitig max. 12 Std.)<br>• **Konto mit „Angemeldet bleiben“ (sowie direkt nach Registrierung):** 30 Tage (verlängert sich bei aktiver Nutzung max. 1× täglich) oder sofort beim Klick auf „Abmelden“ |
| Cookie (`HttpOnly; Secure; SameSite=Lax; Path=/api`) | `edu_robot_link`                                                                 | Nur bei Kopplung eines Netzwerk-Roboters (z. B. `ev3dev`) per Token           | Bindet den freigegebenen Roboter-Token sicher an Ihren Browser, damit Dritte den gekoppelten Roboter nicht steuern können                                  | Sitzungscookie; wird beim Trennen der Roboterverbindung oder beim Schließen des Browsers gelöscht                                                                                                                                                                                                                                                                                         |
| Browser `localStorage`                               | `edu-recent-groups`                                                              | Nur nach Anmeldung in einer Gruppe über Gruppencode oder QR-Code              | Merkt sich lokal auf demselben Endgerät die letzten bis zu 5 verwendeten 6-stelligen Gruppencodes (ohne Mitgliedsnamen oder Passwörter) zur Schnellauswahl | Bleibt lokal im Browser, bis Sie den Code im Anmeldedialog über das `×`-Symbol entfernen oder die Website-Daten im Browser löschen                                                                                                                                                                                                                                                        |
| Browser `sessionStorage`                             | `edu-robot-link`                                                                 | Nur bei aktiver Token-Kopplung eines Netzwerk-Roboters                        | Hält Token und Roboterplattform über ein Neuladen desselben Browser-Tabs hinweg bereit                                                                     | Nur im aktuellen Browser-Tab; wird beim Trennen oder Schließen des Tabs gelöscht                                                                                                                                                                                                                                                                                                          |
| Browser `sessionStorage`                             | `edu-chat-session`, `edu-chat-accepted`, `edu-chat-avatar`                       | Nur beim Öffnen und Bestätigen des KI-Chats „Eddi“                            | Zufällige Tab-Kennung für die Ratenbegrenzung, Vermerk des bestätigten KI-Hinweises und gewähltes Tier-Emoji als Chat-Avatar                               | Nur im aktuellen Browser-Tab; wird beim Schließen des Tabs automatisch gelöscht                                                                                                                                                                                                                                                                                                           |

Sie können Ihren Browser so konfigurieren, dass das Setzen von Cookies und Website-Daten im `localStorage` oder `sessionStorage` eingeschränkt oder blockiert wird bzw. gespeicherte Daten jederzeit gelöscht werden. Bei vollständiger Deaktivierung von Cookies und Website-Speicher können Sie das EDU Lab weiterhin ohne Anmeldung nutzen; eine Konto- oder Gruppenanmeldung ist ohne das Sitzungscookie technisch jedoch nicht möglich.

## 6. Betroffenenrechte und Widerspruchsrecht

Sie haben gegenüber dem Verantwortlichen folgende Rechte hinsichtlich der Sie betreffenden personenbezogenen Daten:

- **Recht auf Widerruf einer Einwilligung (Art. 7 Abs. 3 DSGVO):** Sie (bzw. bei Konten von Minderjährigen unter 16 Jahren die Sorgeberechtigten) haben das Recht, eine einmal erteilte Einwilligung – etwa zur Speicherung der Eltern-E-Mail-Adresse – jederzeit mit Wirkung für die Zukunft zu widerrufen, z. B. durch Ändern/Löschen im Konto oder durch formlose Mitteilung an datenschutz@example.org. Die Rechtmäßigkeit der bis zum Widerruf erfolgten Verarbeitung bleibt hiervon unberührt.
- **Recht auf Auskunft (Art. 15 DSGVO):** Sie können Auskunft über Ihre von uns verarbeiteten personenbezogenen Daten verlangen, insbesondere über die Verarbeitungszwecke, die Kategorien personenbezogener Daten, die konkreten Empfänger bzw. Kategorien von Empfängern, die geplante Speicherdauer, das Bestehen Ihrer Betroffenenrechte, das Beschwerderecht sowie die Herkunft der Daten.
- **Recht auf Berichtigung (Art. 16 DSGVO):** Sie können unverzüglich die Berichtigung unrichtiger oder die Vervollständigung Ihrer bei uns gespeicherten personenbezogenen Daten verlangen.
- **Recht auf Löschung (Art. 17 DSGVO):** Sie können die Löschung Ihrer bei uns gespeicherten personenbezogenen Daten verlangen, soweit die Verarbeitung nicht zur Ausübung des Rechts auf freie Meinungsäußerung und Information, zur Erfüllung einer rechtlichen Verpflichtung, aus Gründen des öffentlichen Interesses oder zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen erforderlich ist. Eigene Benutzerkonten und einzelne Programme können Sie zudem jederzeit unmittelbar selbst in Ihrem Profil löschen.
- **Recht auf Einschränkung der Verarbeitung (Art. 18 DSGVO):** Sie können die Einschränkung der Verarbeitung Ihrer personenbezogenen Daten verlangen, soweit die Richtigkeit der Daten von Ihnen bestritten wird, die Verarbeitung unrechtmäßig ist, wir die Daten nicht länger benötigen, Sie diese jedoch zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen benötigen, oder Sie gemäß Art. 21 DSGVO Widerspruch eingelegt haben.
- **Recht auf Datenübertragbarkeit (Art. 20 DSGVO):** Sie haben das Recht, personenbezogene Daten, die Sie uns auf Grundlage einer Einwilligung oder zur Vertragserfüllung bereitgestellt haben, in einem strukturierten, gängigen und maschinenlesbaren Format zu erhalten oder die Übermittlung an einen anderen Verantwortlichen zu verlangen.
- **Beschwerderecht bei einer Aufsichtsbehörde (Art. 77 DSGVO):** Sie haben das Recht, sich bei einer Datenschutz-Aufsichtsbehörde zu beschweren, insbesondere in dem Mitgliedstaat Ihres gewöhnlichen Aufenthaltsorts, Ihres Arbeitsplatzes oder des Orts des mutmaßlichen Verstoßes. Die für den Sitz des Verantwortlichen zuständige Aufsichtsbehörde ist:

  [Name und Anschrift der zuständigen Datenschutz-Aufsichtsbehörde]

### Pflicht zur Bereitstellung von Daten und automatisierte Entscheidungsfindung (Art. 13 Abs. 2 lit. e, f, Art. 22 DSGVO)

Die Bereitstellung personenbezogener Daten ist weder gesetzlich noch vertraglich vorgeschrieben; Sie können das EDU Lab jederzeit ohne Benutzerkonto nutzen. Lediglich für das optionale Anlegen eines eigenen Benutzerkontos sind ein selbstgewählter Benutzername und ein Passwort erforderlich (die Angabe einer E-Mail-Adresse ist freiwillig). Eine automatisierte Entscheidungsfindung im Einzelfall einschließlich Profiling gemäß Art. 22 DSGVO findet nicht statt.

---

### Information über Ihr Widerspruchsrecht nach Art. 21 DSGVO

**Sie haben das Recht, aus Gründen, die sich aus Ihrer besonderen Situation ergeben, jederzeit gegen die Verarbeitung Sie betreffender personenbezogener Daten, die aufgrund von Art. 6 Abs. 1 S. 1 lit. e DSGVO (Datenverarbeitung im öffentlichen Interesse) oder Art. 6 Abs. 1 S. 1 lit. f DSGVO (Datenverarbeitung auf der Grundlage einer Interessenabwägung) erfolgt, Widerspruch einzulegen.**

**Legen Sie Widerspruch ein, verarbeiten wir Ihre personenbezogenen Daten nicht mehr, es sei denn, wir können zwingende schutzwürdige Gründe für die Verarbeitung nachweisen, die Ihre Interessen, Rechte und Freiheiten überwiegen, oder die Verarbeitung dient der Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen.**

**Eine Verarbeitung personenbezogener Daten zu Zwecken der Direktwerbung oder des Profilings findet im EDU Lab nicht statt.**

**Möchten Sie von Ihrem Widerspruchsrecht Gebrauch machen, genügt eine formlose E-Mail an datenschutz@example.org.**

---

## 7. Datensicherheit

Alle zwischen Ihrem Browser und dem EDU Lab übertragenen Daten werden mit dem aktuellen kryptografischen Standard **TLS (Transport Layer Security)** verschlüsselt übertragen. Sie erkennen eine verschlüsselte Verbindung an der Adresszeile Ihres Browsers (`https://…`) sowie am Verbindungs- bzw. Schloss-Symbol in der Adressleiste.

Darüber hinaus setzen wir geeignete technische und organisatorische Sicherheitsmaßnahmen ein, um Ihre Daten gegen zufällige oder vorsätzliche Manipulationen, teilweisen oder vollständigen Verlust, Zerstörung oder unbefugten Zugriff Dritter zu schützen. Dazu gehören insbesondere strenge HTTP-Sicherheitsrichtlinien (`Strict-Transport-Security`, `Content-Security-Policy`), das ausschließliche Speichern von Passwörtern als gesalzene `scrypt`-Hashes, die getrennte Schlüsselverwaltung für verschlüsselte Gruppen-Bilderpasswörter sowie die Ausführung von Kompiliervorgängen in isolierten, unprivilegierten Containern ohne Internetzugang. Unsere Sicherheitsmaßnahmen werden entsprechend der technologischen Entwicklung fortlaufend überprüft und weiterentwickelt.

## 8. Aktualität und Änderung dieser Datenschutzerklärung

Diese Datenschutzerklärung ist aktuell gültig und hat den **Stand [Monat Jahr]**.

Durch die Weiterentwicklung des EDU Lab und seiner Funktionen oder aufgrund geänderter gesetzlicher bzw. behördlicher Vorgaben kann es notwendig werden, diese Datenschutzerklärung anzupassen. Die jeweils aktuelle Fassung kann jederzeit unter https://lab.example.org/privacy abgerufen und ausgedruckt werden.
