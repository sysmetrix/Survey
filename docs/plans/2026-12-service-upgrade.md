# 서비스 고도화 계획 (2026-12-24, v5.51.0 기준)

목표: 설문 담당자가 만든 보고서의 **숫자와 문장을 그대로 믿고 제출할 수 있게** 한다. 우선순위는 ① 틀린 결과 ② 개인이 드러나는 결과 ③ 쓰기 불편한 화면 ④ 새 기능 순으로 둔다.

## 이번 버전에서 한 일

| 구분 | 내용 | 근거 |
|---|---|---|
| 정확도 | 척도 범위 추정, 복수응답 번호, 응답자 연결, 분산 0 검정, 부정 표현 분류, 달성률 경계 | 코드 감사에서 오류를 재현한 뒤 회귀 테스트 추가 |
| 정확도 | 신뢰구간이 평균차의 것임을 표시, 효과크기 구간 추가 | [APA 보고 기준](https://apastyle.apa.org/jars/quant-table-1.pdf) |
| 정확도 | 긍정응답률에 Wilson 구간. 목표가 구간 안이면 산출 근거에 표시(판정은 그대로) | [Qualtrics Stats iQ](https://www.qualtrics.com/support/stats-iq/analyses/statistical-test-assumptions-technical-details) |
| 해석 | 회고식 사전검사의 장점과 한계, 중도 이탈자의 시작 점수 차이 | [Journal of Youth Development](https://jyd.pitt.edu/ojs/jyd/article/view/19-14-01-RES-01/783) |
| 개인정보 | 5명 미만 집단 합산·생략, 인용문 확인 단계, 가림 범위 확대 | [통계 공표 전 식별 가능성 확인 안내](https://www.korea.kr/news/policyNewsView.do?newsId=148922747) |
| 화면 | 390·768·1024·1400px에서 가로 넘침 제거, 단추·글씨 크기, 초점 가림 방지 | [WCAG 2.2](https://www.w3.org/TR/WCAG22/) |
| 운영 | 서버 승인 없이 기능을 켜는 로컬 스위치, 사라진 서버를 부르던 예약 작업 제거 | 2026-12-02 클라우드 종료 |

### 정한 기준

- **5명 미만 합산**: 국내 공식 숫자 기준은 찾지 못했다. 미국 교육통계 쪽은 [10명](https://oag.ca.gov/sites/all/files/agweb/pdfs/research/gvro-doc-relied-slds-012221.pdf)을 권한다. 소규모 청소년 사업에서 10명을 쓰면 집단 비교가 대부분 사라져 5명으로 정했다. 바꾸려면 `js/narrative/small-groups.js`의 `MIN_SHOWN_N`을 고친다.
- **유의성보다 크기**: 변화량과 구간을 함께 보여 주며, p값만으로 효과를 말하지 않는다([미국통계학회 성명](https://www.stat.berkeley.edu/~aldous/Real_World/ASA_statement.pdf)).
- **자동 가림은 보조 수단**: 이름은 규칙만으로 다 찾을 수 없으므로 내보내기 전에 사람이 읽는다.

## 다음 단계 (아직 하지 않음)

| 순서 | 내용 | 시작 조건 |
|---|---|---|
| 1 | 직원 5명 안팎의 실제 사용 관찰(파일 불러오기 → 보고서 받기) | 참여자와 일정 |
| 2 | 첫 화면에 '같은 설문, 새 자료' 시작 단추와 문항 일치·누락·추가 요약 ([jamovi 사례](https://docs.jamovi.org/usermanual/um_5_updating_data.html)) | 1의 결과 |
| 3 | 소표본 효과크기 구간을 비중심 분포로 계산 ([비교 연구](https://www.tqmp.org/RegularArticles/vol14-4/p242/p242.pdf)) | R 기준값 준비 |
| 4 | t검정과 순위 검정의 결론이 다를 때만 알려 주기 | 문구 검토 |
| 5 | 팝오버·대화상자를 브라우저 기본 기능으로 교체 | 지원 범위 재확인 |
| 6 | 청소년활동 표준 측정도구 원문과 사용 조건 확인 | 원문 확보 |

## 확인하지 못한 것

- 실제 화면 낭독기와 실제 휴대폰에서는 시험하지 않았다. 화면 폭은 헤드리스 브라우저로 확인했다.
- 네이버폼·타입폼의 결과 화면과 개인정보보호위원회 아동·청소년 안내서는 원문을 확인하지 못해 근거로 쓰지 않았다.
