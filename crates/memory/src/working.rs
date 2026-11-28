use protocol::Message;

#[derive(Debug, Clone)]
pub struct WorkingContext {
    pub messages: Vec<Message>,
    pub max_tokens: u64,
}

impl WorkingContext {
    pub fn new(max_tokens: u64) -> Self {
        Self {
            messages: Vec::new(),
            max_tokens,
        }
    }

    pub fn push(&mut self, msg: Message) {
        self.messages.push(msg);
    }

    pub fn estimated_tokens(&self, system_prompt: &str) -> u64 {
        llm::estimate_messages_tokens(system_prompt, &self.messages)
    }
}
