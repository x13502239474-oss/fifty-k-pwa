import { X } from 'lucide-react';

interface RulesModalProps {
  onClose: () => void;
}

export function RulesModal({ onClose }: RulesModalProps) {
  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>中国扑克牌「五十K」核心规则</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gap: 12, fontSize: 13, lineHeight: 1.65, color: 'var(--text-secondary)' }}>
          <section>
            <strong style={{ color: 'var(--text-primary)' }}>1. 发牌与首出</strong>
            <div>
              使用一副 54 张完整扑克牌，四人顺时针逐张发牌（14 / 14 / 13 / 13），无底牌。首局随机起发，后续由上一局上游起发。正常未宣战局由持有 ♠3 的玩家首出，且<strong>首轮第一手出牌必须包含 ♠3</strong>。
            </div>
          </section>

          <section>
            <strong style={{ color: 'var(--text-primary)' }}>2. 隐藏身份与静默原则</strong>
            <div>
              正常情况下大王与小王持有者为队友，无王两人为另一方；开局所有身份隐藏。若同一人同时持大小王，其真实阵营为「一打三」，但允许保持静默伪装成二打二。当大小王公开打出后，牌桌会自动更新已确认的队友/对手标记。
            </div>
          </section>

          <section>
            <strong style={{ color: 'var(--text-primary)' }}>3. 主动宣战</strong>
            <div>
              任何玩家（无论是否持王）均可在出第一张牌前按顺时针表态是否主动宣战一打三。首位宣战者立即公开单人阵营并<strong>优先出牌（不要求含 ♠3）</strong>，最终净胜积分 ×2。宣战局中，独狼一旦出完所有手牌即刻结束本局。
            </div>
          </section>

          <section>
            <strong style={{ color: 'var(--text-primary)' }}>4. 牌面大小与合法牌型</strong>
            <div>
              单张大小：大王 &gt; 小王 &gt; 2 &gt; A &gt; K &gt; ... &gt; 3。计分牌：5（5分）、10（10分）、K（10分），总计 100 分。
              <br />
              • 允许：单张、对子、连对（≥2对，含A不含2）、三带一、三带二（三张带两张散牌）、三带一对、连三带单、连三带二（如两连三各带两张单牌，共10张）、连三带对（等量带牌不混带）、<strong>四带二</strong>（四张3..A+任意两张，<strong>仅作为普通牌型无炸弹效果，可被更大四带二/五十K/炸弹/王炸压制</strong>）。三带及连三的不同带牌方式互不通用，下家只能按同牌型压制（或出五十K/炸弹）。
              <br />
              • <strong>三张尾手单走</strong>：平时三张必须带牌，但<strong>最后一手只剩三张同点数（3..A，不含222）时可不带牌直接单走</strong>。
              <br />
              • <strong>Q大不打牌</strong>：开局首张牌打出前，任意一方手牌最大点数≤Q（即无 K / A / 2 / 大小王）且没有任何四牌炸弹（含四个 Q），无论最大是单 Q、对 Q 还是三张 Q，均可单方面宣布和牌重发。
              <br />
              • 严格禁止：单张顺子、对子2、三张2、非最后一手裸出三张。
            </div>
          </section>

          <section>
            <strong style={{ color: 'var(--text-primary)' }}>5. 五十K与炸弹层级</strong>
            <div>
              双王炸 &gt; 四2炸弹（只要本局有人宣战即可用，不限双王）&gt; 普通四牌炸弹（AAAA..3333）&gt; 真五十K（♠ &gt; ♥ &gt; ♣ &gt; ♦）&gt; 假五十K（互不压制）&gt; 普通牌型。
              <br />
              • <strong>四个 3 拆炸特例</strong>：若起手拿到全部四个 3，且<strong>第一手先出了三个 3</strong>（如三带一/三带二/连三带牌含 333），则剩下的那一张 3 可视为<strong>四个 3 炸弹</strong>使用（仅此情形生效，若第一手出了其他牌、单 3 或对 3 则不成立）。
            </div>
          </section>

          <section>
            <strong style={{ color: 'var(--text-primary)' }}>6. 接风、终局与上供结算</strong>
            <div>
              • 玩家出完牌即刻记录名次并退出后续轮次；若其最后一手赢得本轮且余下人全不要，顺位由其顺时针下一名仍在局中的玩家接风领出。
              <br />
              • 只要任一完整阵营全员出完牌（如 2 打 2 同队包揽一二名，或 1 打 3 独狼出完）或正常局出现三游，本局立刻直接结束，其余未出完手牌中的 5/10/K 分牌直接作废。
              <br />
              • 上供：2打2中上游方搭档非末游则对方上供 20 分（上游与末游同队则打平）；1打3中独狼上游收 20、二游打平、三/末游付 20。不足 20 分扣至 0 分，胜方仍得 20 分。
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
