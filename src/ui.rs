use std::collections::VecDeque;
use std::io;
use std::sync::Arc;
use std::time::Duration;

use ratatui::{
    backend::CrosstermBackend,
    layout::{Constraint, Direction, Layout},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, List, ListItem},
    Frame, Terminal,
};
use tokio::io::AsyncReadExt;
use tokio::sync::{mpsc, Notify};

const MAX_MSG_PER_ACCOUNT: usize = 20;

#[derive(Debug, Clone)]
pub enum UiEvent {
    Status {
        name: String,
        status: AccountStatus,
    },
    Log {
        name: String,
        text: String,
    },
    Message {
        name: String,
        kind: MessageKind,
        timestamp: Option<i64>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum AccountStatus {
    Disconnected,
    Connecting,
    Connected,
    Reconnecting(u32),
    Error(String),
    Shutdown,
}

#[derive(Debug, Clone)]
pub enum MessageKind {
    Sms { title: String, body: String },
    WhatsApp { title: String, body: String },
}

#[derive(Debug, Clone)]
struct SubLine {
    text: String,
    style: Style,
}

struct AccountState {
    name: String,
    status: AccountStatus,
    lines: VecDeque<SubLine>,
}

pub struct UiApp {
    accounts: Vec<AccountState>,
}

impl UiApp {
    pub fn new(names: &[String]) -> Self {
        let accounts: Vec<AccountState> = names
            .iter()
            .map(|n| AccountState {
                name: n.clone(),
                status: AccountStatus::Disconnected,
                lines: VecDeque::with_capacity(MAX_MSG_PER_ACCOUNT),
            })
            .collect();
        Self { accounts }
    }

    fn push_line(&mut self, name: &str, line: SubLine) {
        if let Some(acc) = self.accounts.iter_mut().find(|a| a.name == name) {
            if acc.lines.len() >= MAX_MSG_PER_ACCOUNT {
                acc.lines.pop_front();
            }
            acc.lines.push_back(line);
        }
    }

    pub fn handle(&mut self, event: UiEvent) {
        match event {
            UiEvent::Status { name, status } => {
                if let Some(acc) = self.accounts.iter_mut().find(|a| a.name == name) {
                    acc.status = status;
                }
            }
            UiEvent::Log { name, text } => {
                self.push_line(&name, SubLine {
                    text,
                    style: Style::default().fg(Color::DarkGray),
                });
            }
            UiEvent::Message {
                name,
                kind,
                timestamp,
            } => {
                let (tag, title, body, style) = match &kind {
                    MessageKind::Sms { title, body } => {
                        ("SMS", title, body, Style::default().fg(Color::Cyan))
                    }
                    MessageKind::WhatsApp { title, body } => {
                        ("WA", title, body, Style::default().fg(Color::Green))
                    }
                };
                let ts = timestamp
                    .map(epoch_to_hms)
                    .unwrap_or_else(now_hms);
                let display = format!("{}  {}  {}: {}", ts, tag, title, body);
                self.push_line(&name, SubLine { text: display, style });
            }
        }
    }

    fn status_indicator(status: &AccountStatus) -> (String, Style) {
        match status {
            AccountStatus::Disconnected => (" ○ ".into(), Style::default().fg(Color::DarkGray)),
            AccountStatus::Connecting => (" ◐ ".into(), Style::default().fg(Color::Yellow)),
            AccountStatus::Connected => {
                (" ● ".into(), Style::default().fg(Color::Green).add_modifier(Modifier::BOLD))
            }
            AccountStatus::Reconnecting(n) => {
                (format!(" ◐ reconn({})", n), Style::default().fg(Color::Yellow))
            }
            AccountStatus::Error(e) => {
                (format!(" ✗ {}", e), Style::default().fg(Color::Red))
            }
            AccountStatus::Shutdown => (" ○ ".into(), Style::default().fg(Color::DarkGray)),
        }
    }

    pub fn render(&self, frame: &mut Frame) {
        let area = frame.area();
        let layout = Layout::default()
            .direction(Direction::Vertical)
            .constraints(vec![
                Constraint::Length(1),
                Constraint::Min(1),
                Constraint::Length(1),
            ])
            .split(area);

        let title = Line::from(" pbsms — Pushbullet SMS Viewer ")
            .style(Style::default().add_modifier(Modifier::BOLD));
        frame.render_widget(title, layout[0]);

        let footer = Line::from(" Ctrl+C / q to quit ")
            .style(Style::default().fg(Color::DarkGray));
        frame.render_widget(footer, layout[2]);

        let items: Vec<ListItem> = self.accounts.iter().map(|acc| {
            let (indicator, status_style) = Self::status_indicator(&acc.status);
            let mut lines = vec![
                Line::from(vec![
                    Span::styled(indicator, status_style),
                    Span::styled(&acc.name, Style::default().add_modifier(Modifier::BOLD)),
                ]),
            ];
            for sub in &acc.lines {
                lines.push(Line::from(Span::styled(
                    format!("  {}", sub.text),
                    sub.style,
                )));
            }
            ListItem::new(lines)
        }).collect();

        let list = List::new(items)
            .block(
                Block::default()
                    .borders(Borders::ALL)
                    .title(" Accounts ")
                    .title_alignment(ratatui::layout::Alignment::Center),
            );

        frame.render_widget(list, layout[1]);
    }
}

pub async fn run_tui(
    account_names: Vec<String>,
    mut event_rx: mpsc::Receiver<UiEvent>,
    shutdown: Arc<Notify>,
) -> io::Result<()> {
    let mut terminal = setup_terminal()?;
    let mut app = UiApp::new(&account_names);
    let mut tick = tokio::time::interval(Duration::from_millis(200));
    let mut stdin = tokio::io::stdin();
    let mut key_buf = [0u8; 1];

    loop {
        terminal.draw(|f| app.render(f))?;

        tokio::select! {
            result = stdin.read(&mut key_buf) => {
                if let Ok(1) = result
                    && (key_buf[0] == 0x03 || key_buf[0] == b'q' || key_buf[0] == b'Q')
                {
                    break;
                }
            }
            Some(event) = event_rx.recv() => {
                app.handle(event);
            }
            _ = tick.tick() => {}
        }
    }

    shutdown.notify_waiters();

    tokio::time::sleep(Duration::from_millis(200)).await;
    while let Ok(event) = event_rx.try_recv() {
        app.handle(event);
    }
    terminal.draw(|f| app.render(f))?;

    restore_terminal(&mut terminal)?;
    Ok(())
}

fn setup_terminal() -> io::Result<Terminal<CrosstermBackend<io::Stdout>>> {
    crossterm::terminal::enable_raw_mode()?;
    let mut stdout = io::stdout();
    crossterm::execute!(stdout, crossterm::terminal::EnterAlternateScreen)?;
    let backend = CrosstermBackend::new(stdout);
    let terminal = Terminal::new(backend)?;
    Ok(terminal)
}

fn restore_terminal(terminal: &mut Terminal<CrosstermBackend<io::Stdout>>) -> io::Result<()> {
    crossterm::execute!(
        terminal.backend_mut(),
        crossterm::terminal::LeaveAlternateScreen
    )?;
    crossterm::terminal::disable_raw_mode()?;
    Ok(())
}

fn epoch_to_hms(secs: i64) -> String {
    let s = if secs < 0 { 0 } else { secs % 86400 };
    let h = s / 3600;
    let m = (s % 3600) / 60;
    let sec = s % 60;
    format!("{:02}:{:02}:{:02}", h, m, sec)
}

fn now_hms() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    epoch_to_hms(secs)
}

