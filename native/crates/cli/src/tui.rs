use crate::client::{HarnessConfig, build_http_client, rpc_call};
use crossterm::event::{self, Event, KeyCode, KeyEventKind, KeyModifiers};
use crossterm::execute;
use crossterm::terminal::{EnterAlternateScreen, LeaveAlternateScreen, disable_raw_mode, enable_raw_mode};
use ratatui::Terminal;
use ratatui::backend::CrosstermBackend;
use ratatui::layout::{Constraint, Direction, Layout};
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, Paragraph, Wrap};
use serde_json::{Value, json};
use std::io;
use std::time::Duration;

struct TerminalGuard;

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = disable_raw_mode();
        let _ = execute!(io::stdout(), LeaveAlternateScreen);
    }
}

pub async fn run_tui(
    cfg: HarnessConfig,
    cwd: Option<String>,
    initial_session: Option<String>,
    model: Option<String>,
) -> Result<(), String> {
    let client = build_http_client(30)?;
    let mut session_id = initial_session;
    let mut messages: Vec<(String, String)> = Vec::new();
    let mut input = String::new();
    let mut status_line = format!("Connected target: {} | Esc/Ctrl+C quit | Enter send", cfg.base_url);

    if session_id.is_none() {
        let mut init_body = serde_json::Map::new();
        if let Some(ref c) = cwd {
            init_body.insert("cwd".into(), json!(c));
        }
        if let Some(ref m) = model {
            init_body.insert("model".into(), json!(m));
        }
        match rpc_call(&client, &cfg, "agent.new-session", Some(Value::Object(init_body))).await {
            Ok(created) => {
                if let Some(id) = created.get("sessionId").and_then(Value::as_str) {
                    session_id = Some(id.to_string());
                    status_line = format!("Session: {id} | Enter send | Esc quit");
                }
            }
            Err(err) => {
                messages.push(("system".into(), format!("Harness offline or error: {err}")));
            }
        }
    }

    enable_raw_mode().map_err(|e| format!("raw mode failed: {e}"))?;
    let mut stdout = io::stdout();
    execute!(stdout, EnterAlternateScreen).map_err(|e| format!("alt screen failed: {e}"))?;
    let _guard = TerminalGuard;

    let backend = CrosstermBackend::new(stdout);
    let mut terminal = Terminal::new(backend).map_err(|e| format!("terminal init failed: {e}"))?;

    loop {
        terminal
            .draw(|frame| {
                let chunks = Layout::default()
                    .direction(Direction::Vertical)
                    .constraints([
                        Constraint::Length(3),
                        Constraint::Min(5),
                        Constraint::Length(3),
                    ])
                    .split(frame.area());

                let header = Paragraph::new(status_line.as_str())
                    .style(Style::default().fg(Color::Cyan))
                    .block(Block::default().borders(Borders::ALL).title("Agent CLI"));
                frame.render_widget(header, chunks[0]);

                let body_lines: Vec<Line> = if messages.is_empty() {
                    vec![Line::from(Span::styled(
                        "Type a prompt below and press Enter...",
                        Style::default().fg(Color::DarkGray),
                    ))]
                } else {
                    messages
                        .iter()
                        .map(|(role, text)| {
                            let role_style = if role == "user" {
                                Style::default().fg(Color::Green).add_modifier(Modifier::BOLD)
                            } else if role == "agent" {
                                Style::default().fg(Color::Blue).add_modifier(Modifier::BOLD)
                            } else {
                                Style::default().fg(Color::Yellow)
                            };
                            Line::from(vec![
                                Span::styled(format!("[{role}] "), role_style),
                                Span::raw(text.as_str()),
                            ])
                        })
                        .collect()
                };

                let transcript = Paragraph::new(body_lines)
                    .wrap(Wrap { trim: false })
                    .block(Block::default().borders(Borders::ALL).title("Transcript"));
                frame.render_widget(transcript, chunks[1]);

                let composer = Paragraph::new(input.as_str())
                    .block(Block::default().borders(Borders::ALL).title("Prompt"));
                frame.render_widget(composer, chunks[2]);
            })
            .map_err(|e| format!("draw failed: {e}"))?;

        if event::poll(Duration::from_millis(100)).map_err(|e| e.to_string())? {
            if let Event::Key(key) = event::read().map_err(|e| e.to_string())? {
                if key.kind != KeyEventKind::Press {
                    continue;
                }
                if key.code == KeyCode::Esc
                    || (key.code == KeyCode::Char('c') && key.modifiers.contains(KeyModifiers::CONTROL))
                {
                    break;
                }
                match key.code {
                    KeyCode::Backspace => {
                        input.pop();
                    }
                    KeyCode::Enter => {
                        let prompt = input.trim().to_string();
                        input.clear();
                        if prompt.is_empty() {
                            continue;
                        }
                        messages.push(("user".into(), prompt.clone()));
                        if let Some(ref sid) = session_id {
                            let res = rpc_call(
                                &client,
                                &cfg,
                                "agent.prompt",
                                Some(json!({ "sessionId": sid, "prompt": prompt })),
                            )
                            .await;
                            match res {
                                Ok(val) => {
                                    let reply = val
                                        .get("text")
                                        .and_then(Value::as_str)
                                        .map(str::to_string)
                                        .unwrap_or_else(|| serde_json::to_string(&val).unwrap_or_default());
                                    messages.push(("agent".into(), reply));
                                }
                                Err(err) => {
                                    messages.push(("error".into(), err));
                                }
                            }
                        } else {
                            messages.push(("error".into(), "No active session".into()));
                        }
                    }
                    KeyCode::Char(ch) => {
                        input.push(ch);
                    }
                    _ => {}
                }
            }
        }
    }

    Ok(())
}
